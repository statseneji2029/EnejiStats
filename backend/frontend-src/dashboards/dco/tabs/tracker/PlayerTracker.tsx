/**
 * PlayerTracker — individual tracking for up to three assigned players of one match.
 * Each player has their own action stream, position, minutes and (when requested) heatmap.
 *
 * Every action is one step (playerEngine.ts): the event with its time and pitch location, the
 * player's field state before and after, and the goal it put on the scoreboard. Undo and redo move
 * whole steps, so a pass that is undone takes its heatmap point with it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { trackerApi } from '../../api';
import ModalDrawer from '../../components/ModalDrawer';
import { errorText, uid as newId } from '../../lib/format';
import { useDco } from '../../state/useDco';
import type { Assignment, Dict, PlayerEvent, Side, TrackedPlayer, TrackingContext } from '../../types';
import ChoiceMatrix from './ChoiceMatrix';
import ClockBar from './ClockBar';
import Pitch from './Pitch';
import { clearLocal, loadLocal, readGps, saveLocal, storageKey } from './clubEngine';
import { POSITION_GROUPS, positionCategory, positionName } from '../../lib/positions';
import { PLAYER_METRICS, isGoalkeeper, label, needsLocation, sectionsFor, type Metric } from './metrics';
import {
  additionStepFor, adoptLineup, applyStepToPlayers, applyStepToScore, buildPlayerEvent, changePosition, countOf, enterField, eventsFromDraft, failureOf,
  lastStepIndex, leavingReason, lineupSpot, minutesOf, playerFrom, playerPayload, positionDisplay, positionLogFromDraft, scoreChangeOf, sentOff, setRole,
  snapshotOf, successOf, withPositions, type PlayerState, type Step,
} from './playerEngine';
import { INITIAL_CLOCK, minuteLabel, useMatchClock } from './useMatchClock';

const NOT_TRACKED: [string, string][] = [
  ['did_not_play', 'Named in the squad but did not play'], ['not_in_squad', 'Not in the matchday squad'], ['absent', 'Did not attend the match'],
  ['withdrawn', 'Withdrawn before playing (injury or illness)'], ['match_not_played', 'Match was not played'],
  ['no_recordable_action', 'Played but had no recordable action'], ['other', 'Other'],
];
interface Flow { metric: string; step: 'choose' | 'reason' | 'pitch'; outcome: string | null; type?: string; reason?: string | null; }
/** A player whose match has ended: their stats are submitted when the countdown runs out. */
interface AutoSubmit { assignmentId: string; why: 'substituted' | 'second_yellow' | 'red'; minute: string; until: number; }
const AUTO_SUBMIT_MS = 5000;
const MAX_HISTORY = 300;
const subbedOffNow = (p: TrackedPlayer): boolean => p.events.some((e) => e.metric === 'substitutions' && e.valueType === 'off');
const LEFT_WORDS = { substituted: 'was substituted off', second_yellow: 'was sent off for a second yellow card', red: 'was sent off' } as const;

export interface PlayerTrackerProps { context: TrackingContext; assignments: Assignment[]; draft: Dict | null; kickoffAt: number | null; kickoffLabel: string; }

export default function PlayerTracker({ context, assignments, draft, kickoffAt, kickoffLabel }: PlayerTrackerProps) {
  const { uid, toast, reload, closeTracker, goTab, setTrackerBusy } = useDco();
  const lead = assignments[0];
  const key = storageKey(uid, 'player', assignments.map((a) => a.id));
  const restored = useMemo<PlayerState | null>(() => {
    const local = loadLocal<PlayerState>(key);
    if (local?.players?.length) return { ...local, players: local.players.map((p) => withPositions(p)) };
    const rows: Dict[] = Array.isArray(draft?.players) ? draft!.players : [];
    if (!rows.length) return null;
    const players = assignments.map((a) => {
      const row = rows.find((r) => r.assignment_id === a.id || (a.playerId && r.player_id === a.playerId));
      const base = playerFrom(a, context);
      if (!row) return base;
      const log = positionLogFromDraft(row);
      return withPositions({ ...base, position: row.position || base.position, mainPosition: row.start_position || row.main_position || base.mainPosition, ...(log ? { positionLog: log } : {}),
        events: eventsFromDraft(row), participation: (row.participation_seconds_by_period as [number, number]) ?? base.participation }, base);
    });
    const saved = draft?.match?.score;
    return { players, clock: INITIAL_CLOCK, score: { home: Number(saved?.home) || 0, away: Number(saved?.away) || 0 } };
  }, [key]);

  const clock = useMatchClock(restored?.clock ?? INITIAL_CLOCK);
  const [players, setPlayers] = useState<TrackedPlayer[]>(() => {
    const saved = restored?.players ?? [];
    return assignments.map((a) => { const base = playerFrom(a, context); const kept = saved.find((p) => p.assignmentId === a.id); return kept ? withPositions(kept, base) : base; });
  });
  const [score, setScore] = useState<Record<Side, number>>(restored?.score ?? { home: 0, away: 0 });
  const [history, setHistory] = useState<Step[]>(restored?.history ?? []);
  const [redoStack, setRedoStack] = useState<Step[]>(restored?.redo ?? []);
  const [activeId, setActiveId] = useState(players[0]?.assignmentId ?? '');
  const [flow, setFlow] = useState<Flow | null>(null);
  const [review, setReview] = useState<TrackedPlayer[] | null>(null);
  const [reporting, setReporting] = useState<TrackedPlayer | null>(null);
  const [reason, setReason] = useState({ code: NOT_TRACKED[0][0], note: '' });
  const [busy, setBusy] = useState(false);
  const [presence, setPresence] = useState('');
  const [auto, setAuto] = useState<AutoSubmit | null>(null);
  const [, setAutoTick] = useState(0);
  const [logOpen, setLogOpen] = useState(false);
  const submissionId = useRef(newId());
  const dirty = useRef(false);
  const done = useRef(false);
  const liveContext = useRef(context);
  const names: Record<Side, string> = { home: context.match.home_team || lead.homeTeam || 'Home', away: context.match.away_team || lead.awayTeam || 'Away' };
  // When another officer tracks the whole match, that tracker owns the scoreboard and this one only shows it.
  const [liveScore, setLiveScore] = useState<Record<Side, number> | null>(context.live?.source === 'club' ? { home: Number(context.live.home_score) || 0, away: Number(context.live.away_score) || 0 } : null);
  const clubOwnsScore = liveScore !== null;
  const state = useRef<PlayerState>({ players, clock: clock.snapshot, score, history, redo: redoStack });
  state.current = { players, clock: clock.snapshot, score, history, redo: redoStack };
  const active = players.find((p) => p.assignmentId === activeId) ?? players[0];

  useEffect(() => { if (restored && restored.players.some((p) => p.events.length)) toast('Your saved tracking was restored.', 'info'); }, []);
  useEffect(() => { setTrackerBusy(clock.started && !done.current); return () => setTrackerBusy(false); }, [clock.started, setTrackerBusy]);
  useEffect(() => { if (!players.length && !done.current) { done.current = true; clearLocal(key); closeTracker(); goTab('assignments'); } }, [players.length]);

  // Minutes played: every second of running clock counts for the players who are on the field.
  const lastTick = useRef(0);
  useEffect(() => {
    if (!clock.running) { lastTick.current = 0; return undefined; }
    lastTick.current = Date.now();
    const period = clock.period;
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = Math.floor((now - lastTick.current) / 1000);
      if (delta < 1) return;
      lastTick.current += delta * 1000;
      setPlayers((list) => list.map((p) => (p.onField ? { ...p, participation: period === 1 ? [p.participation[0] + delta, p.participation[1]] : [p.participation[0], p.participation[1] + delta] } : p)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [clock.running, clock.period]);

  /* ── Saving: local copy at once, live scoreboard and server draft in the background ── */
  const publish = useCallback(() => {
    const current = state.current;
    if (done.current || current.clock.phase === 'pre' || clubOwnsScore) return;
    const phase = current.clock.phase;
    trackerApi.live(uid, {
      assignmentId: lead.id, matchId: context.match_id, homeTeam: names.home, awayTeam: names.away, score: current.score, events: [],
      status: phase === 'half_time' ? 'half_time' : phase === 'full_time' ? 'finished' : 'live', period: phase === 'second_half' || phase === 'full_time' ? 2 : 1,
      elapsedSeconds: Math.floor(current.clock.base + (current.clock.startedAt ? (Date.now() - current.clock.startedAt) / 1000 : 0)), running: current.clock.startedAt !== null,
    }).catch(() => undefined);
  }, [uid, lead.id, context.match_id, clubOwnsScore]);
  useEffect(() => { if (!done.current) { saveLocal(key, state.current); dirty.current = true; } }, [players, score, history, redoStack, clock.snapshot, key]);
  useEffect(() => { const timer = window.setTimeout(publish, 900); return () => window.clearTimeout(timer); }, [score, clock.snapshot, publish]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (done.current || state.current.clock.phase === 'pre') return;
      publish();
      if (dirty.current && state.current.players.length) {
        dirty.current = false;
        trackerApi.saveDraft(uid, playerPayload('draft', uid, context, lead, state.current.players, state.current, 'autosave')).catch(() => { dirty.current = true; });
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [uid, context, lead, publish]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      trackerApi.context(lead.id).then((fresh) => {
        liveContext.current = fresh;
        if (fresh.live?.source === 'club') setLiveScore({ home: Number(fresh.live.home_score) || 0, away: Number(fresh.live.away_score) || 0 });
        // A lineup submitted or revised after the tracker opened still sets the start position, until kickoff.
        if (state.current.clock.phase === 'pre') setPlayers((list) => { const next = list.map((p) => adoptLineup(p, fresh)); return next.some((p, i) => p !== list[i]) ? next : list; });
      }).catch(() => undefined);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [lead.id]);

  // Venue presence: one fix a minute per assignment, which also backs a later "not tracked" report.
  useEffect(() => {
    const ping = async () => {
      const fix = await readGps();
      if (!fix) { setPresence('Location is off'); return; }
      for (const player of state.current.players) {
        try {
          const result = await trackerApi.presence(uid, { assignment_id: player.assignmentId, ...fix });
          setPresence(result.inside ? `At ${result.venue_name} · ${Math.floor((result.on_site_s || 0) / 60)} min` : `${result.distance_m} m from ${result.venue_name}`);
        } catch (error) { setPresence(errorText(error, '')); }
      }
    };
    void ping();
    const timer = window.setInterval(() => { if (!document.hidden) void ping(); }, 60000);
    return () => window.clearInterval(timer);
  }, [uid]);

  /* ── Steps: record, undo, redo ── */
  const stepId = () => newId();
  const forward = (step: Step) => {
    setPlayers((list) => applyStepToPlayers(list, step, 'redo'));
    if (step.score) setScore((current) => applyStepToScore(current, step, 'redo'));
  };
  const backward = (step: Step) => {
    setPlayers((list) => applyStepToPlayers(list, step, 'undo'));
    if (step.score) setScore((current) => applyStepToScore(current, step, 'undo'));
  };
  const commit = (step: Step) => { forward(step); setHistory((steps) => [...steps, step].slice(-MAX_HISTORY)); setRedoStack([]); };
  /** A player whose match has ended is submitted after a short countdown the officer can stop. */
  const afterLeaving = (step: Step) => {
    const why = leavingReason(step.added[0]);
    if (!why || !step.assignmentId) return;
    setAuto({ assignmentId: step.assignmentId, why, minute: minuteLabel(clock.period, clock.seconds), until: Date.now() + AUTO_SUBMIT_MS });
  };
  const scoreLine = (next: Record<Side, number>) => `${names.home} ${next.home}–${next.away} ${names.away}`;

  const lastTap = useRef({ sig: '', at: 0 });
  const record = (next: Flow, location: { x: number; y: number } | null) => {
    if (!active || !next.type) return;
    const signature = `${active.assignmentId}|${next.metric}|${next.outcome}|${next.type}|${next.reason ?? ''}`;
    if (lastTap.current.sig === signature && Date.now() - lastTap.current.at < 600) { setFlow(null); return; }   // double tap
    lastTap.current = { sig: signature, at: Date.now() };
    const heatmap = active.requiresHeatmap && needsLocation(next.metric, active.position);
    const event = buildPlayerEvent(active, { metric: next.metric, outcome: next.outcome, type: next.type, reason: next.reason, location }, clock.snapshot, heatmap);
    let changed = active;
    // A substitute's first spell starts the moment they come on, in the position set for them.
    if (next.metric === 'substitutions') changed = next.type === 'on' ? { ...enterField(active, clock.snapshot), onField: true } : { ...active, onField: false };
    if (next.metric === 'cards' && next.type !== 'yellow') changed = { ...active, onField: false };
    const step: Step = {
      id: stepId(), assignmentId: active.assignmentId, label: `${PLAYER_METRICS[next.metric].label} · ${active.name}`, added: [event], removed: [],
      before: snapshotOf(active), after: snapshotOf(changed), score: clubOwnsScore ? null : scoreChangeOf(active, next.metric, next.outcome, active.position),
    };
    commit(step);
    setFlow(null);
    if (step.score) toast(`${next.metric === 'goals' ? `Goal for ${active.name}` : `Goal conceded by ${active.name}`} — ${scoreLine(applyStepToScore(score, step, 'redo'))}`, 'success', 3200);
    else toast(`${PLAYER_METRICS[next.metric].label} recorded for ${active.name}`, 'success', 1400);
    afterLeaving(step);
  };
  const openMetric = (metric: Metric) => {
    if (!active) return;
    if (!clock.inPlay) { toast(clock.phase === 'pre' ? 'Kick off before recording actions.' : clock.phase === 'half_time' ? 'Start the second half before recording actions.' : 'The match has ended.', 'warning'); return; }
    if (!active.onField && !(metric.key === 'substitutions' && !sentOff(active)) && metric.key !== 'cards') { toast(`${active.name} is not on the field.`, 'warning'); return; }
    if (metric.key === 'cards' && sentOff(active)) { toast(`${active.name} has already been sent off.`, 'warning'); return; }
    if (metric.key === 'substitutions') {
      if (!active.onField && subbedOffNow(active)) { toast(`${active.name} has already been substituted off and cannot come back on.`, 'warning'); return; }
      setFlow({ metric: metric.key, step: 'reason', outcome: null, type: active.onField ? 'off' : 'on' });
      return;
    }
    setFlow({ metric: metric.key, step: 'choose', outcome: null });
  };
  const pick = (outcome: string | null, type: string) => {
    if (!flow || !active) return;
    let chosen = type;
    if (flow.metric === 'cards' && type === 'yellow' && active.events.some((e) => e.metric === 'cards' && e.valueType === 'yellow')) chosen = 'second_yellow';
    const next: Flow = { ...flow, outcome, type: chosen };
    if (active.requiresHeatmap && needsLocation(next.metric, active.position)) { setFlow({ ...next, step: 'pitch' }); return; }
    record(next, null);
  };
  const movePlayer = (to: string) => {
    if (!active || to === active.position) return;
    const live = clock.started && active.onField && active.positionLog.length > 0;
    const moved = changePosition(active, to, clock.snapshot);
    if (moved === active) return;
    commit({ id: stepId(), assignmentId: active.assignmentId, label: `Position ${to} · ${active.name}`, added: [], removed: [], before: snapshotOf(active), after: snapshotOf(moved), score: null });
    toast(live ? `${active.name} moved to ${to} at ${minuteLabel(clock.period, clock.seconds)}. Actions from now are recorded at ${to}.` : `${active.name} will ${active.lineupRole === 'substitute' && !active.onField ? 'come on' : 'start'} at ${to}.`, 'info', 4200);
  };
  const chooseRole = (role: 'starter' | 'substitute') => {
    if (!active) return;
    const changed = setRole(active, role);
    if (changed === active) return;
    setPlayers((list) => list.map((p) => (p.assignmentId === active.assignmentId ? changed : p)));
    // Earlier position corrections belong to the role that was just replaced.
    setHistory((steps) => steps.filter((s) => s.assignmentId !== active.assignmentId));
    setRedoStack((steps) => steps.filter((s) => s.assignmentId !== active.assignmentId));
    toast(role === 'starter' ? `${active.name} starts the match.` : `${active.name} starts on the bench. Tap “Sub on” when they enter.`, 'info', 3600);
  };
  const manualScore = (side: Side, delta: 1 | -1) => {
    const step: Step = { id: stepId(), assignmentId: null, label: `${names[side]} goal ${delta > 0 ? 'added' : 'removed'}`, added: [], removed: [], before: null, after: null, score: { side, delta } };
    commit(step);
  };
  const undo = () => {
    if (!active) return;
    const index = lastStepIndex(history, active.assignmentId);
    let step: Step | null = index >= 0 ? history[index] : null;
    if (step) setHistory((steps) => steps.filter((s) => s.id !== step!.id));
    else if (active.events.length) {
      // Tracking restored from a saved draft has no history: the latest event is taken back, with everything it changed.
      const last = active.events[active.events.length - 1];
      step = additionStepFor(active, last, stepId(), `${PLAYER_METRICS[last.metric]?.label ?? 'Action'} · ${active.name}`, !clubOwnsScore);
    }
    if (!step) return;
    backward(step);
    setRedoStack((steps) => [...steps, step!].slice(-MAX_HISTORY));
    setFlow(null);
    if (auto && auto.assignmentId === step.assignmentId) setAuto(null);
    toast(`Undid: ${step.label}${step.added.some((e) => e.location) ? ' (and its pitch location)' : ''}${step.score ? ` — ${scoreLine(applyStepToScore(score, step, 'undo'))}` : ''}.`, 'info', 2600);
  };
  const redo = () => {
    if (!active) return;
    const index = lastStepIndex(redoStack, active.assignmentId);
    if (index < 0) return;
    const step = redoStack[index];
    forward(step);
    setRedoStack((steps) => steps.filter((s) => s.id !== step.id));
    setHistory((steps) => [...steps, step].slice(-MAX_HISTORY));
    toast(`Restored: ${step.label}.`, 'info', 2200);
    afterLeaving(step);
  };
  /** Take one action out of the log, wherever it is in the list. Redo puts it back. */
  const removeEvent = (event: PlayerEvent) => {
    if (!active) return;
    const step = additionStepFor(active, event, stepId(), `${PLAYER_METRICS[event.metric]?.label ?? 'Action'} · ${active.name}`, !clubOwnsScore);
    backward(step);
    setHistory((steps) => steps.filter((s) => !s.added.some((e) => e.eventId === event.eventId)));
    setRedoStack((steps) => [...steps, step].slice(-MAX_HISTORY));
    toast(`Removed: ${step.label}.`, 'info', 2200);
  };

  /* ── Submitting ── */
  const finish = async (submittedIds: string[]) => {
    const remaining = state.current.players.filter((p) => !submittedIds.includes(p.assignmentId));
    await reload(['assignments', 'metrics', 'notifications']);
    if (remaining.length) {
      setPlayers(remaining); setActiveId(remaining[0].assignmentId); submissionId.current = newId();
      setHistory((steps) => steps.filter((s) => !s.assignmentId || !submittedIds.includes(s.assignmentId)));
      setRedoStack((steps) => steps.filter((s) => !s.assignmentId || !submittedIds.includes(s.assignmentId)));
      return;
    }
    publish();   // the last score and full-time state reach Livescore before the tracker closes
    done.current = true;
    clearLocal(key);
    setTrackerBusy(false);
    closeTracker();
    goTab('assignments');
  };
  const submit = async (list: TrackedPlayer[]) => {
    if (busy || !list.length) return;
    const empty = list.find((p) => !p.events.length);
    if (empty) { toast(`${empty.name} has no recorded action. Use "Could not track" to report why instead.`, 'warning', 7000); return; }
    setBusy(true);
    try {
      const fix = (await readGps(4000)) ?? {};
      const { geo_lat: _a, geo_lon: _b, ...geo } = fix as Dict;
      const current = state.current;
      const fresh = list.map((p) => current.players.find((x) => x.assignmentId === p.assignmentId) ?? p);
      const trigger = current.clock.phase === 'full_time' && fresh.length === current.players.length ? 'match_end' : 'individual';
      await trackerApi.submit(uid, playerPayload('submit', uid, context, lead, fresh, clubOwnsScore && liveScore ? { ...current, score: liveScore } : current, trigger, geo), submissionId.current);
      toast(`Stats submitted for ${fresh.map((p) => p.name).join(', ')}${lead.approvalMode === 'supervisor_review' ? ' — awaiting supervisor approval' : ''}.`, 'success', 8000);
      setReview(null);
      await finish(fresh.map((p) => p.assignmentId));
    } catch (error) { toast(errorText(error, 'The stats could not be submitted. Your tracking is safe — try again.'), 'error', 9000); } finally { setBusy(false); }
  };
  const submitRef = useRef(submit);
  submitRef.current = submit;

  // The countdown after a substitution or a sending-off. It runs on the clock, not on ticks, so it cannot drift.
  useEffect(() => {
    if (!auto) return undefined;
    const timer = window.setInterval(() => {
      if (Date.now() < auto.until) { setAutoTick((n) => n + 1); return; }
      window.clearInterval(timer);
      setAuto(null);
      setFlow(null);
      const player = state.current.players.find((p) => p.assignmentId === auto.assignmentId);
      if (player) void submitRef.current([player]);
    }, 200);
    return () => window.clearInterval(timer);
  }, [auto]);
  const submitNow = () => {
    if (!auto) return;
    const player = players.find((p) => p.assignmentId === auto.assignmentId);
    setAuto(null);
    if (player) void submit([player]);
  };

  const report = async () => {
    const player = reporting;
    if (!player || busy) return;
    if (reason.code === 'other' && reason.note.trim().length < 10) { toast('Describe the reason in at least 10 characters.', 'warning'); return; }
    setBusy(true);
    try {
      const fix = await readGps();
      if (!fix) { toast('Turn on location: the report must be sent from the venue.', 'warning', 7000); return; }
      await trackerApi.submit(uid, {
        schemaVersion: 2, mode: 'submit', dcoId: uid, assignmentId: player.assignmentId, assignmentIds: [player.assignmentId], tracking_type: 'reason',
        reason_code: reason.code, reason: reason.note.trim(), geoLat: fix.geoLat, geoLon: fix.geoLon, geo_accuracy: fix.geo_accuracy, geo_captured_at: fix.geo_captured_at,
        match: { id: context.match_id, homeTeam: names.home, awayTeam: names.away },
      }, newId());
      toast(`Report sent for ${player.name}.`, 'success', 6000);
      setReporting(null);
      await finish([player.assignmentId]);
    } catch (error) { toast(errorText(error, 'The report could not be sent.'), 'error', 9000); } finally { setBusy(false); }
  };

  if (!active) return null;
  const metric = flow ? PLAYER_METRICS[flow.metric] : null;
  const sections = sectionsFor(active.position, active.category);
  const recent = [...active.events].reverse().slice(0, 40);
  const latestId = active.events[active.events.length - 1]?.eventId;
  const eventLine = (e: PlayerEvent) => [e.outcome ? label(e.outcome) : '', label(e.valueType), e.attributes?.reason ? label(e.attributes.reason) : ''].filter(Boolean).join(' · ');
  const subbedOff = active.events.some((e) => e.metric === 'substitutions' && e.valueType === 'off');
  const canUndo = lastStepIndex(history, active.assignmentId) >= 0 || active.events.length > 0;
  const canRedo = lastStepIndex(redoStack, active.assignmentId) >= 0;
  const lineupDecides = !!lineupSpot(liveContext.current, active.playerId);
  const roleOpen = !active.events.length && !lineupDecides;
  const autoPlayer = auto ? players.find((p) => p.assignmentId === auto.assignmentId) : null;
  const autoLeft = auto ? Math.max(0, Math.ceil((auto.until - Date.now()) / 1000)) : 0;
  const located = active.events.filter((e) => e.location).length;
  const meta = [context.match.competition, context.match.venue, context.match.match_date].filter(Boolean).join(' · ');

  return (
    <div class="tk">
      <ClockBar title="Player stats tracker" meta={meta} clock={clock} homeTeam={names.home} awayTeam={names.away}
        home={liveScore ? liveScore.home : score.home} away={liveScore ? liveScore.away : score.away} kickoffAt={kickoffAt} kickoffLabel={kickoffLabel}
        onScore={clubOwnsScore ? undefined : manualScore} onFullTime={() => { clock.fullTime(); setReview(players); }} locked={busy}
        aside={presence ? <span class="tk-sync" title="Your location against the venue"><i class="fas fa-location-dot" aria-hidden="true"></i> {presence}</span> : null}>
        {clubOwnsScore
          ? <p class="tk-match__hint">The score is kept by the officer tracking the whole match.</p>
          : <p class="tk-match__hint">A goal recorded for a tracked player, or conceded by a tracked goalkeeper, is added to the score. Use − and + for every other goal.</p>}
      </ClockBar>

      <div class="tk-tabs" role="tablist" aria-label="Mounted players">
        {players.map((p) => (
          <button type="button" key={p.assignmentId} role="tab" aria-selected={p.assignmentId === active.assignmentId}
            class={`tk-tab tk-tab--${p.team} ${p.assignmentId === active.assignmentId ? 'is-active' : ''} ${p.onField ? '' : 'is-off'}`} onClick={() => setActiveId(p.assignmentId)}>
            <span class="tk-tab__name">{p.jerseyNumber ? `${p.jerseyNumber} · ` : ''}{p.name}</span>
            <span class="tk-tab__meta">{positionDisplay(p)}{isGoalkeeper(p.position) ? ' · GK' : ''} · {minutesOf(p)}' · {p.events.length}{p.onField ? '' : sentOff(p) ? ' · sent off' : ' · off'}</span>
          </button>
        ))}
      </div>

      <section class="tk-bar" aria-label={`${active.name}: position and status`}>
        <div class="tk-bar__row">
          <label class="tk-bar__pos">
            <span>{active.lineupRole === 'substitute' && !active.onField && !subbedOff ? 'Comes on at' : clock.started ? 'Position' : 'Starts at'}</span>
            <select class="dc-select" value={active.position} aria-describedby="tk-pos-note" onChange={(event) => movePlayer(event.currentTarget.value)}>
              {POSITION_GROUPS.some(([, codes]) => codes.includes(active.position)) ? null : <option value={active.position}>{active.position}</option>}
              {POSITION_GROUPS.map(([group, codes]) => <optgroup key={group} label={`${group}s`}>{codes.map((code) => <option key={code} value={code}>{code} — {positionName(code)}</option>)}</optgroup>)}
            </select>
          </label>
          {roleOpen ? (
            <span class="tk-role" role="group" aria-label="Starting status">
              <button type="button" class={active.lineupRole !== 'substitute' ? 'is-on' : ''} aria-pressed={active.lineupRole !== 'substitute'} onClick={() => chooseRole('starter')}>Starting</button>
              <button type="button" class={active.lineupRole === 'substitute' ? 'is-on' : ''} aria-pressed={active.lineupRole === 'substitute'} onClick={() => chooseRole('substitute')}>Substitute</button>
            </span>
          ) : null}
          <span class={`tk-state ${active.onField ? 'tk-state--on' : 'tk-state--off'}`}>{sentOff(active) ? 'Sent off' : active.onField ? 'On the field' : subbedOff ? 'Substituted off' : 'On the bench'} · {minutesOf(active)}'</span>
          {active.requiresHeatmap ? <span class="tk-state tk-state--heat"><i class="fas fa-fire" aria-hidden="true"></i> Heatmap{located ? ` · ${located}` : ''}</span> : null}
        </div>
        <div class="tk-bar__row tk-bar__row--actions">
          <button type="button" class="tk-act" disabled={!canUndo} onClick={undo}><i class="fas fa-rotate-left" aria-hidden="true"></i> Undo</button>
          <button type="button" class="tk-act" disabled={!canRedo} onClick={redo}><i class="fas fa-rotate-right" aria-hidden="true"></i> Redo</button>
          <button type="button" class="tk-act tk-act--submit" disabled={busy || !clock.started} onClick={() => setReview([active])}><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit</button>
          <button type="button" class="tk-act tk-act--warn" disabled={busy || active.events.length > 0} title={active.events.length ? 'Actions are recorded for this player' : undefined} onClick={() => setReporting(active)}><i class="fas fa-user-slash" aria-hidden="true"></i> Not tracked</button>
        </div>
        <details class="tk-positions" id="tk-pos-note">
          <summary><i class="fas fa-shirt" aria-hidden="true"></i> {positionDisplay(active)} on the report · {active.club || names[active.team]} ({active.team}){active.level ? ` · ${active.level}` : ''}</summary>
          {active.positionLog.length ? (
            <ol class="tk-positions__spells" aria-label="Positions played">
              {active.positionLog.map((spell, index) => <li key={`${spell.position}-${spell.matchSeconds}-${index}`}><strong>{spell.position}</strong> from {Math.floor(spell.matchSeconds / 60)}'</li>)}
            </ol>
          ) : <p>Named as a substitute — set the position, then tap “Sub on” when they enter.</p>}
          <p>
            {active.positionSource === 'lineup' ? "Start position from the club's lineup." : 'The club has not submitted a lineup — confirm the position and starting status before kickoff.'}
            {active.registeredPosition && active.registeredPosition !== active.mainPosition ? ` Registered as ${active.registeredPosition}${positionCategory(active.registeredPosition) ? ` (${positionCategory(active.registeredPosition)})` : ''}.` : ''}
            {lineupDecides && !active.events.length ? " Starting status comes from the club's lineup." : ''}
          </p>
        </details>
      </section>

      <section class="tk-pad" aria-label={`Actions for ${active.name}`}>
        {sections.map((section) => (
          <div class={`tk-group tk-group--${section.id}`} key={section.id}>
            <h3 class="tk-group__title">{section.title}</h3>
            <div class="tk-grid">
              {section.metrics.map((m) => {
                const total = countOf(active, m.key);
                const ok = successOf(active, m.key), bad = failureOf(active, m.key);
                const name = m.key === 'substitutions' ? (active.onField ? 'Sub off' : subbedOff ? 'Subbed off' : 'Sub on') : m.short ?? m.label;
                return (
                  <button type="button" key={m.key} class={`tk-stat ${flow?.metric === m.key ? 'is-open' : ''}`} onClick={() => openMetric(m)}
                    aria-label={m.outcomes ? `${m.label}: ${ok} successful, ${bad} unsuccessful` : `${m.label}: ${total}`}>
                    <span class="tk-stat__label">{name}</span>
                    {m.outcomes
                      ? <span class="tk-stat__val"><span class="tk-ok"><i class="fas fa-check" aria-hidden="true"></i>{ok}</span><span class="tk-bad"><i class="fas fa-xmark" aria-hidden="true"></i>{bad}</span></span>
                      : <span class="tk-stat__val tk-stat__val--total">{total}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section class="tk-logcard">
        <button type="button" class="tk-collapse" aria-expanded={logOpen} onClick={() => setLogOpen((open) => !open)}>
          <span><i class="fas fa-list-ol" aria-hidden="true"></i> {active.name} — {active.events.length} action{active.events.length === 1 ? '' : 's'}{active.requiresHeatmap ? ` · ${located} on the pitch` : ''}</span>
          <i class={`fas fa-chevron-${logOpen ? 'up' : 'down'}`} aria-hidden="true"></i>
        </button>
        {logOpen ? (
          <>
            {active.requiresHeatmap ? <Pitch key={`map-${active.assignmentId}-${located}`} direction={active.attackingDirection} points={active.events} /> : null}
            {recent.length === 0 ? <p class="dc-muted">Nothing recorded for this player yet.</p> : (
              <ol class="tk-log">{recent.map((e) => {
                const structural = e.metric === 'substitutions' || e.metric === 'cards';
                return (
                  <li key={e.eventId} class={`tk-log__item tk-log__item--${active.team}`}>
                    <span class="tk-log__minute">{minuteLabel(e.clock.period, e.clock.elapsedSeconds)}</span>
                    <span class="tk-log__main"><strong>{PLAYER_METRICS[e.metric]?.label ?? label(e.metric)}</strong>{e.location ? <i class="fas fa-location-dot tk-log__pin" title="Has a pitch location" aria-label="Has a pitch location"></i> : null}<span class="tk-log__detail">{eventLine(e)}</span></span>
                    {!structural || e.eventId === latestId
                      ? <button type="button" class="tk-log__remove" aria-label={`Remove ${PLAYER_METRICS[e.metric]?.label ?? e.metric} at ${minuteLabel(e.clock.period, e.clock.elapsedSeconds)}`} onClick={() => removeEvent(e)}><i class="fas fa-xmark" aria-hidden="true"></i></button>
                      : <span></span>}
                  </li>
                );
              })}</ol>
            )}
          </>
        ) : null}
      </section>

      {flow && metric ? (
        <ModalDrawer title={`${flow.metric === 'substitutions' ? (flow.type === 'on' ? 'Sub on' : 'Sub off') : metric.label} · ${active.name}`} onClose={() => setFlow(null)} width={flow.step === 'pitch' ? 640 : 480}>
          {flow.step === 'choose' ? (
            <>
              <div class="tk-flow__label">{metric.outcomes ? 'Tap the result next to the type' : 'Type'}</div>
              <ChoiceMatrix metric={metric} hideTypes={flow.metric === 'cards' ? ['second_yellow'] : []} onPick={pick} />
              {flow.metric === 'cards' && active.events.some((e) => e.metric === 'cards' && e.valueType === 'yellow') ? <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> {active.name} is already booked: another yellow is recorded as a second yellow and sends them off.</p> : null}
              {flow.metric === 'shots_faced' ? <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> A goal conceded is added to {names[active.team === 'home' ? 'away' : 'home']}'s score.</p> : null}
            </>
          ) : null}
          {flow.step === 'reason' ? (
            <>
              <div class="tk-flow__label">{flow.type === 'on' ? `Why is ${active.name} coming on?` : `Why is ${active.name} going off?`}</div>
              <div class="tk-choices">{metric.reasons!.map(([k, text]) => <button type="button" key={k} class="tk-choice" onClick={() => record({ ...flow, reason: k }, null)}>{text}</button>)}</div>
              {flow.type === 'off' ? <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Going off ends this player's match: their stats are submitted after a 5-second countdown you can stop.</p> : null}
            </>
          ) : null}
          {flow.step === 'pitch' ? (
            <>
              <div class="tk-flow__label">Tap where it happened</div>
              <Pitch direction={active.attackingDirection} points={active.events} onPick={(x, y) => record(flow, { x, y })} />
              <button type="button" class="btn btn-sm btn-outline" onClick={() => setPlayers((list) => list.map((p) => (p.assignmentId === active.assignmentId ? { ...p, attackingDirection: p.attackingDirection === 'left-to-right' ? 'right-to-left' : 'left-to-right' } : p)))}><i class="fas fa-right-left" aria-hidden="true"></i> Switch attacking direction</button>
            </>
          ) : null}
          <div class="btn-row">
            {flow.step === 'pitch' ? <button type="button" class="btn btn-outline" onClick={() => setFlow({ ...flow, step: 'choose', outcome: null, type: undefined })}><i class="fas fa-arrow-left" aria-hidden="true"></i> Back</button> : null}
            <button type="button" class="btn btn-outline" onClick={() => setFlow(null)}>Cancel</button>
          </div>
        </ModalDrawer>
      ) : null}

      {auto && autoPlayer ? (
        <ModalDrawer title={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Submitting {autoPlayer.name}'s stats</>} onClose={() => setAuto(null)} width={460} dismissOnBackdrop={false}>
          <div class="tk-auto" role="alert">
            <div class="tk-auto__ring" style={`--tk-left:${Math.max(0, (auto.until - Date.now()) / AUTO_SUBMIT_MS)}`} aria-hidden="true"><span>{autoLeft}</span></div>
            <p><strong>{autoPlayer.name}</strong> {LEFT_WORDS[auto.why]} at {auto.minute}. Their match is over, so their {autoPlayer.events.length} recorded action{autoPlayer.events.length === 1 ? '' : 's'} and {minutesOf(autoPlayer)} minute{minutesOf(autoPlayer) === 1 ? '' : 's'} will be submitted in <strong>{autoLeft} second{autoLeft === 1 ? '' : 's'}</strong>.</p>
          </div>
          <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> {lead.approvalMode === 'supervisor_review' ? 'The stats go to your supervisor for approval.' : "The stats are published to the player's Stats page."} A submission cannot be undone.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" data-autofocus onClick={() => setAuto(null)}>Keep tracking</button>
            <button type="button" class="btn btn-warn-outline" onClick={undo}><i class="fas fa-rotate-left" aria-hidden="true"></i> Undo it</button>
            <button type="button" class="btn btn-primary" disabled={busy} onClick={submitNow}><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit now</button>
          </div>
        </ModalDrawer>
      ) : null}

      {review ? (
        <ModalDrawer title={<><i class="fas fa-clipboard-check" aria-hidden="true"></i> Review before submitting</>} onClose={() => { if (!busy) setReview(null); }} width={720} dismissOnBackdrop={false}>
          {review.map((p) => {
            const current = players.find((x) => x.assignmentId === p.assignmentId) ?? p;
            return (
              <div key={p.assignmentId} class="tk-review__team">
                <h4>{current.name} · {positionDisplay(current)} · {minutesOf(current)} min · {current.events.length} actions</h4>
                <p class="dc-muted">Position on the report: <strong>{positionDisplay(current)}</strong>{current.positionLog.length > 1 ? ` — ${current.positionLog.map((spell) => `${spell.position} from ${Math.floor(spell.matchSeconds / 60)}'`).join(', ')}` : ''}</p>
                {current.events.length === 0 ? <p class="dc-muted">No actions recorded.</p> : (
                  <div class="tk-review__chips">{sectionsFor(current.position, current.category).flatMap((s) => s.metrics).filter((m) => countOf(current, m.key)).map((m) => (
                    <span key={m.key} class="dc-chip">{m.label} {m.outcomes
                      ? <><span class="tk-ok"><i class="fas fa-check" aria-hidden="true"></i>{successOf(current, m.key)}</span><span class="tk-bad"><i class="fas fa-xmark" aria-hidden="true"></i>{failureOf(current, m.key)}</span></>
                      : <strong>{countOf(current, m.key)}</strong>}</span>
                  ))}</div>
                )}
              </div>
            );
          })}
          <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Submitting {lead.approvalMode === 'supervisor_review' ? 'sends these stats to your supervisor for approval' : "publishes these stats to the player's Stats page"} and closes the assignment. This cannot be undone.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" disabled={busy} onClick={() => setReview(null)}>Keep tracking</button>
            <button type="button" class="btn btn-primary" disabled={busy} onClick={() => { void submit(review); }}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Submitting…</> : <><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit stats</>}</button>
          </div>
        </ModalDrawer>
      ) : null}

      {reporting ? (
        <ModalDrawer title={<><i class="fas fa-user-slash" aria-hidden="true"></i> Could not track {reporting.name}</>} onClose={() => { if (!busy) setReporting(null); }} width={520} dismissOnBackdrop={false}>
          <p class="info-note"><i class="fas fa-location-dot" aria-hidden="true"></i> This report is checked against your location at the venue{presence ? ` (${presence})` : ''}.</p>
          <div class="form-group"><label for="tk-reason">Why was the player not tracked?</label>
            <select id="tk-reason" class="dc-select" value={reason.code} onChange={(event) => setReason({ ...reason, code: event.currentTarget.value })}>{NOT_TRACKED.map(([code, text]) => <option key={code} value={code}>{text}</option>)}</select></div>
          <div class="form-group"><label for="tk-reason-note">Details{reason.code === 'other' ? ' (required)' : ' (optional)'}</label>
            <textarea id="tk-reason-note" rows={3} maxLength={500} value={reason.note} onInput={(event) => setReason({ ...reason, note: event.currentTarget.value })}></textarea></div>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" disabled={busy} onClick={() => setReporting(null)}>Cancel</button>
            <button type="button" class="btn btn-danger" disabled={busy} onClick={() => { void report(); }}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Sending…</> : 'Send report'}</button>
          </div>
        </ModalDrawer>
      ) : null}
    </div>
  );
}
