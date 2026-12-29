/**
 * PlayerTracker — individual tracking for up to three assigned players of one match.
 * Each player has their own action stream, position, minutes and (when requested) heatmap.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { trackerApi } from '../../api';
import ModalDrawer from '../../components/ModalDrawer';
import { errorText, uid as newId } from '../../lib/format';
import { useDco } from '../../state/useDco';
import type { Assignment, Dict, PlayerEvent, Side, TrackedPlayer, TrackingContext } from '../../types';
import ClockBar from './ClockBar';
import Pitch from './Pitch';
import { clearLocal, loadLocal, readGps, saveLocal, storageKey } from './clubEngine';
import { POSITION_GROUPS, positionCategory, positionName } from '../../lib/positions';
import { PLAYER_METRICS, label, needsLocation, sectionsFor, type Metric } from './metrics';
import { adoptLineup, buildPlayerEvent, changePosition, countOf, enterField, eventsFromDraft, minutesOf, playerFrom, playerPayload, positionDisplay, positionLogFromDraft, sentOff, successOf, undoPositionChange, withPositions, type PlayerState } from './playerEngine';
import { INITIAL_CLOCK, minuteLabel, useMatchClock } from './useMatchClock';

const NOT_TRACKED: [string, string][] = [
  ['did_not_play', 'Named in the squad but did not play'], ['not_in_squad', 'Not in the matchday squad'], ['absent', 'Did not attend the match'],
  ['withdrawn', 'Withdrawn before playing (injury or illness)'], ['match_not_played', 'Match was not played'],
  ['no_recordable_action', 'Played but had no recordable action'], ['other', 'Other'],
];
interface Flow { metric: string; step: 'outcome' | 'type' | 'reason' | 'pitch'; outcome: string | null; type?: string; reason?: string | null; }

export interface PlayerTrackerProps { context: TrackingContext; assignments: Assignment[]; draft: Dict | null; }

export default function PlayerTracker({ context, assignments, draft }: PlayerTrackerProps) {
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
    return { players, clock: INITIAL_CLOCK, score: { home: 0, away: 0 } };
  }, [key]);

  const clock = useMatchClock(restored?.clock ?? INITIAL_CLOCK);
  const [players, setPlayers] = useState<TrackedPlayer[]>(() => {
    const saved = restored?.players ?? [];
    return assignments.map((a) => { const base = playerFrom(a, context); const kept = saved.find((p) => p.assignmentId === a.id); return kept ? withPositions(kept, base) : base; });
  });
  const [score, setScore] = useState<Record<Side, number>>(restored?.score ?? { home: 0, away: 0 });
  const [activeId, setActiveId] = useState(players[0]?.assignmentId ?? '');
  const [flow, setFlow] = useState<Flow | null>(null);
  const [review, setReview] = useState<TrackedPlayer[] | null>(null);
  const [reporting, setReporting] = useState<TrackedPlayer | null>(null);
  const [reason, setReason] = useState({ code: NOT_TRACKED[0][0], note: '' });
  const [busy, setBusy] = useState(false);
  const [presence, setPresence] = useState('');
  const submissionId = useRef(newId());
  const dirty = useRef(false);
  const done = useRef(false);
  const names: Record<Side, string> = { home: context.match.home_team || lead.homeTeam || 'Home', away: context.match.away_team || lead.awayTeam || 'Away' };
  // When another officer tracks the whole match, that tracker owns the scoreboard and this one only shows it.
  const [liveScore, setLiveScore] = useState<Record<Side, number> | null>(context.live?.source === 'club' ? { home: Number(context.live.home_score) || 0, away: Number(context.live.away_score) || 0 } : null);
  const clubOwnsScore = liveScore !== null;
  const state = useRef<PlayerState>({ players, clock: clock.snapshot, score });
  state.current = { players, clock: clock.snapshot, score };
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
  useEffect(() => { if (!done.current) { saveLocal(key, state.current); dirty.current = true; } }, [players, score, clock.snapshot, key]);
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
      if (!fix) { setPresence('Location is off — turn it on so your presence at the venue is recorded.'); return; }
      for (const player of state.current.players) {
        try {
          const result = await trackerApi.presence(uid, { assignment_id: player.assignmentId, ...fix });
          setPresence(result.inside ? `At ${result.venue_name} · ${Math.floor((result.on_site_s || 0) / 60)} min recorded` : `${result.distance_m} m from ${result.venue_name}`);
        } catch (error) { setPresence(errorText(error, '')); }
      }
    };
    void ping();
    const timer = window.setInterval(() => { if (!document.hidden) void ping(); }, 60000);
    return () => window.clearInterval(timer);
  }, [uid]);

  /* ── Recording ── */
  const patch = (assignmentId: string, change: (p: TrackedPlayer) => TrackedPlayer) => setPlayers((list) => list.map((p) => (p.assignmentId === assignmentId ? change(p) : p)));
  const lastTap = useRef({ sig: '', at: 0 });
  const record = (next: Flow, location: { x: number; y: number } | null) => {
    if (!active || !next.type) return;
    const signature = `${active.assignmentId}|${next.metric}|${next.outcome}|${next.type}|${next.reason ?? ''}`;
    if (lastTap.current.sig === signature && Date.now() - lastTap.current.at < 600) { setFlow(null); return; }   // double tap
    lastTap.current = { sig: signature, at: Date.now() };
    const heatmap = active.requiresHeatmap && needsLocation(next.metric, active.position);
    const event = buildPlayerEvent(active, { metric: next.metric, outcome: next.outcome, type: next.type, reason: next.reason, location }, clock.snapshot, heatmap);
    patch(active.assignmentId, (p) => {
      let onField = p.onField;
      if (next.metric === 'substitutions') onField = next.type === 'on';
      if (next.metric === 'cards' && next.type !== 'yellow') onField = false;
      // A substitute's first spell starts the moment they come on, in the position set for them.
      const entered = next.metric === 'substitutions' && next.type === 'on' ? enterField(p, clock.snapshot) : p;
      return { ...entered, onField, events: [...p.events, event] };
    });
    setFlow(null);
    toast(`${PLAYER_METRICS[next.metric].label} recorded for ${active.name}`, 'success', 1600);
  };
  const afterType = (next: Flow) => {
    const metric = PLAYER_METRICS[next.metric];
    if (metric.reasons && !next.reason && next.step !== 'reason') { setFlow({ ...next, step: 'reason' }); return; }
    if (active?.requiresHeatmap && needsLocation(next.metric, active.position)) { setFlow({ ...next, step: 'pitch' }); return; }
    record(next, null);
  };
  const openMetric = (metric: Metric) => {
    if (!active) return;
    if (!clock.inPlay) { toast(clock.phase === 'pre' ? 'Kick off before recording actions.' : clock.phase === 'half_time' ? 'Start the second half before recording actions.' : 'The match has ended.', 'warning'); return; }
    if (!active.onField && !(metric.key === 'substitutions' && !sentOff(active)) && metric.key !== 'cards') { toast(`${active.name} is not on the field.`, 'warning'); return; }
    if (metric.key === 'cards' && sentOff(active)) { toast(`${active.name} has already been sent off.`, 'warning'); return; }
    if (metric.key === 'substitutions') { afterType({ metric: metric.key, step: 'type', outcome: null, type: active.onField ? 'off' : 'on' }); return; }
    if (metric.outcomes?.length) setFlow({ metric: metric.key, step: 'outcome', outcome: null });
    else if (metric.types.length === 1) afterType({ metric: metric.key, step: 'type', outcome: null, type: metric.types[0][0] });
    else setFlow({ metric: metric.key, step: 'type', outcome: null });
  };
  const movePlayer = (to: string) => {
    if (!active || to === active.position) return;
    const live = clock.started && active.onField && active.positionLog.length > 0;
    patch(active.assignmentId, (p) => changePosition(p, to, clock.snapshot));
    toast(live ? `${active.name} moved to ${to} at ${minuteLabel(clock.period, clock.seconds)}. Actions from now are recorded at ${to}.` : `${active.name} will ${active.lineupRole === 'substitute' && !active.onField ? 'come on' : 'start'} at ${to}.`, 'info', 4200);
  };
  const chooseType = (type: string) => {
    if (!flow || !active) return;
    let chosen = type;
    if (flow.metric === 'cards' && type === 'yellow' && active.events.some((e) => e.metric === 'cards' && e.valueType === 'yellow')) { chosen = 'second_yellow'; toast(`Second yellow — ${active.name} is sent off.`, 'warning', 5000); }
    afterType({ ...flow, type: chosen });
  };
  const undo = () => {
    if (!active?.events.length) return;
    const last = active.events[active.events.length - 1];
    patch(active.assignmentId, (p) => {
      const events = p.events.slice(0, -1);
      const lastSub = [...events].reverse().find((e) => e.metric === 'substitutions');
      const dismissed = events.some((e) => e.metric === 'cards' && e.valueType !== 'yellow');
      // With no substitution left, a starter is back on the field and a named substitute back on the bench.
      const onField = !dismissed && (lastSub ? lastSub.valueType === 'on' : p.lineupRole !== 'substitute');
      const neverEntered = p.lineupRole === 'substitute' && !events.some((e) => e.metric === 'substitutions' && e.valueType === 'on');
      return { ...p, events, onField, positionLog: neverEntered ? [] : p.positionLog };
    });
    toast(`Undid ${PLAYER_METRICS[last.metric]?.label.toLowerCase() ?? 'action'} for ${active.name}.`, 'info', 1800);
  };

  /* ── Submitting ── */
  const finish = async (submittedIds: string[]) => {
    const remaining = state.current.players.filter((p) => !submittedIds.includes(p.assignmentId));
    await reload(['assignments', 'metrics', 'notifications']);
    if (remaining.length) { setPlayers(remaining); setActiveId(remaining[0].assignmentId); submissionId.current = newId(); return; }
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
      const trigger = clock.phase === 'full_time' && list.length === players.length ? 'match_end' : 'individual';
      await trackerApi.submit(uid, playerPayload('submit', uid, context, lead, list, state.current, trigger, geo), submissionId.current);
      toast(`Stats submitted for ${list.map((p) => p.name).join(', ')}${lead.approvalMode === 'supervisor_review' ? ' — awaiting supervisor approval' : ''}.`, 'success', 8000);
      setReview(null);
      await finish(list.map((p) => p.assignmentId));
    } catch (error) { toast(errorText(error, 'The stats could not be submitted. Your tracking is safe — try again.'), 'error', 9000); } finally { setBusy(false); }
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
  const recent = [...active.events].reverse().slice(0, 30);
  const eventLine = (e: PlayerEvent) => [e.outcome ? label(e.outcome) : '', label(e.valueType), e.attributes?.reason ? label(e.attributes.reason) : ''].filter(Boolean).join(' · ');

  return (
    <div class="tk">
      <div class="card tk-head">
        <div>
          <div class="dc-asg__eyebrow">Player tracker</div>
          <h2 class="tk-head__title">{names.home} vs {names.away}</h2>
          <div class="dc-muted">{[context.match.competition, context.match.venue, context.match.match_date].filter(Boolean).join(' · ')}</div>
        </div>
        <div class="tk-head__side">{presence ? <span class="tk-sync"><i class="fas fa-location-dot" aria-hidden="true"></i> {presence}</span> : null}</div>
      </div>

      <ClockBar clock={clock} homeTeam={names.home} awayTeam={names.away} home={liveScore ? liveScore.home : score.home} away={liveScore ? liveScore.away : score.away}
        onFullTime={() => { clock.fullTime(); setReview(players); }} locked={busy}>
        {clubOwnsScore ? <div class="tk-possession__hint">The score is kept by the officer tracking the whole match.</div> : (
          <div class="tk-steppers" role="group" aria-label="Match score">
            {(['home', 'away'] as Side[]).map((side) => (
              <span key={side} class="tk-stepper">
                <button type="button" aria-label={`Remove a goal for ${names[side]}`} disabled={!score[side]} onClick={() => setScore((s) => ({ ...s, [side]: Math.max(0, s[side] - 1) }))}>−</button>
                <span>{side === 'home' ? 'Home' : 'Away'} goal</span>
                <button type="button" aria-label={`Add a goal for ${names[side]}`} disabled={!clock.started} onClick={() => setScore((s) => ({ ...s, [side]: s[side] + 1 }))}>+</button>
              </span>
            ))}
          </div>
        )}
      </ClockBar>

      <div class="tk-tabs" role="tablist" aria-label="Mounted players">
        {players.map((p) => (
          <button type="button" key={p.assignmentId} role="tab" aria-selected={p.assignmentId === active.assignmentId} class={`tk-tab tk-tab--${p.team} ${p.assignmentId === active.assignmentId ? 'is-active' : ''}`} onClick={() => setActiveId(p.assignmentId)}>
            <span class="dc-shirt">{p.jerseyNumber || '–'}</span>
            <span><strong>{p.name}</strong><small>{positionDisplay(p)} · {p.events.length} actions · {minutesOf(p)}'{p.onField ? '' : ' · off'}</small></span>
          </button>
        ))}
      </div>

      <div class="card tk-player">
        <div class="tk-player__info">
          <div><strong>{active.name}</strong> <span class="dc-muted">· {active.club || names[active.team]} ({active.team === 'home' ? 'home' : 'away'}){active.level ? ` · ${active.level}` : ''}</span></div>
          <div class="tk-player__controls">
            <label>{clock.started && active.onField ? 'Position now' : active.lineupRole === 'substitute' && !active.onField ? 'Comes on at' : 'Starts at'}{' '}
              <select class="dc-select" value={active.position} aria-describedby="tk-pos-note" onChange={(event) => movePlayer(event.currentTarget.value)}>
                {POSITION_GROUPS.some(([, codes]) => codes.includes(active.position)) ? null : <option value={active.position}>{active.position}</option>}
                {POSITION_GROUPS.map(([group, codes]) => <optgroup key={group} label={`${group}s`}>{codes.map((code) => <option key={code} value={code}>{code} — {positionName(code)}</option>)}</optgroup>)}
              </select>
            </label>
            <span class={`badge ${active.onField ? 'badge-green' : 'badge-red'}`}>{sentOff(active) ? 'Sent off' : active.onField ? 'On the field' : 'Off the field'} · {minutesOf(active)} min</span>
            {active.requiresHeatmap ? <span class="dc-chip dc-chip--on"><i class="fas fa-fire" aria-hidden="true"></i> Heatmap</span> : null}
          </div>
        </div>
        <div class="tk-positions" id="tk-pos-note">
          <span class="tk-positions__report" title="How the position will read on the stats report"><i class="fas fa-shirt" aria-hidden="true"></i> {positionDisplay(active)}</span>
          {active.positionLog.length ? (
            <ol class="tk-positions__spells" aria-label="Positions played">
              {active.positionLog.map((spell, index) => <li key={`${spell.position}-${spell.matchSeconds}-${index}`}><strong>{spell.position}</strong> from {Math.floor(spell.matchSeconds / 60)}'</li>)}
            </ol>
          ) : <span class="dc-muted">Named as a substitute — set the position, then tap “Sub on” when they enter.</span>}
          {active.positionLog.length > 1 ? <button type="button" class="tk-positions__undo" onClick={() => patch(active.assignmentId, undoPositionChange)}><i class="fas fa-rotate-left" aria-hidden="true"></i> Undo position change</button> : null}
          <span class="tk-positions__source">
            {active.positionSource === 'lineup' ? "Start position from the club's lineup" : 'The club has not submitted a lineup — confirm the position before kickoff'}
            {active.registeredPosition && active.registeredPosition !== active.mainPosition ? ` · registered as ${active.registeredPosition}${positionCategory(active.registeredPosition) ? ` (${positionCategory(active.registeredPosition)})` : ''}` : ''}
          </span>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-sm btn-outline" disabled={!active.events.length} onClick={undo}><i class="fas fa-rotate-left" aria-hidden="true"></i> Undo last</button>
          <button type="button" class="btn btn-sm btn-outline" disabled={busy || !clock.started} onClick={() => setReview([active])}><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit this player</button>
          <button type="button" class="btn btn-sm btn-warn-outline" disabled={busy || active.events.length > 0} title={active.events.length ? 'Actions are recorded for this player' : undefined} onClick={() => setReporting(active)}><i class="fas fa-user-slash" aria-hidden="true"></i> Could not track</button>
        </div>
      </div>

      {sections.map((section) => (
        <div class="card" key={section.id}>
          <div class="card-title">{section.title}</div>
          <div class="tk-metrics">
            {section.metrics.map((m) => {
              const total = countOf(active, m.key);
              return (
                <button type="button" key={m.key} class="tk-metric" onClick={() => openMetric(m)} aria-label={`${m.label}: ${total}`}>
                  <i class={`fas ${m.icon}`} aria-hidden="true"></i>
                  <span class="tk-metric__label">{m.key === 'substitutions' ? (active.onField ? 'Sub off' : 'Sub on') : m.label}</span>
                  <span class="tk-metric__counts"><span class="tk-count tk-count--home">{total}</span>{m.outcomes ? <span class="tk-count tk-count--ok">{successOf(active, m.key)} ✓</span> : null}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div class="card">
        <div class="card-title"><i class="fas fa-list-ol" aria-hidden="true"></i> {active.name} — actions ({active.events.length})</div>
        {active.requiresHeatmap && active.events.some((e) => e.location) ? <Pitch direction={active.attackingDirection} points={active.events} /> : null}
        {recent.length === 0 ? <p class="dc-muted">Nothing recorded for this player yet.</p> : (
          <ol class="tk-log">{recent.map((e) => (
            <li key={e.eventId} class={`tk-log__item tk-log__item--${active.team}`}>
              <span class="tk-log__minute">{minuteLabel(e.clock.period, e.clock.elapsedSeconds)}</span>
              <span class="tk-log__main"><strong>{PLAYER_METRICS[e.metric]?.label ?? label(e.metric)}</strong><span class="tk-log__detail">{eventLine(e)}</span></span>
            </li>
          ))}</ol>
        )}
      </div>

      {flow && metric ? (
        <ModalDrawer title={`${metric.label} · ${active.name}`} onClose={() => setFlow(null)} width={flow.step === 'pitch' ? 640 : 480}>
          {flow.step === 'outcome' ? <><div class="tk-flow__label">Outcome</div><div class="tk-choices">{metric.outcomes!.map(([k, text]) => <button type="button" key={k} class="tk-choice" onClick={() => (metric.types.length === 1 ? afterType({ ...flow, outcome: k, type: metric.types[0][0] }) : setFlow({ ...flow, outcome: k, step: 'type' }))}>{text}</button>)}</div></> : null}
          {flow.step === 'type' ? <><div class="tk-flow__label">Type</div><div class="tk-choices">{metric.types.filter(([k]) => !(flow.metric === 'cards' && k === 'second_yellow')).map(([k, text]) => <button type="button" key={k} class="tk-choice" onClick={() => chooseType(k)}>{text}</button>)}</div></> : null}
          {flow.step === 'reason' ? <><div class="tk-flow__label">Reason for the substitution</div><div class="tk-choices">{metric.reasons!.map(([k, text]) => <button type="button" key={k} class="tk-choice" onClick={() => afterType({ ...flow, reason: k })}>{text}</button>)}</div></> : null}
          {flow.step === 'pitch' ? (
            <>
              <div class="tk-flow__label">Tap where it happened</div>
              <Pitch direction={active.attackingDirection} points={active.events} onPick={(x, y) => record(flow, { x, y })} />
              <button type="button" class="btn btn-sm btn-outline" onClick={() => patch(active.assignmentId, (p) => ({ ...p, attackingDirection: p.attackingDirection === 'left-to-right' ? 'right-to-left' : 'left-to-right' }))}><i class="fas fa-right-left" aria-hidden="true"></i> Switch attacking direction</button>
            </>
          ) : null}
          <div class="btn-row"><button type="button" class="btn btn-outline" onClick={() => setFlow(null)}>Cancel</button></div>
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
                  <div class="tk-review__chips">{sectionsFor(current.position, current.category).flatMap((s) => s.metrics).filter((m) => countOf(current, m.key)).map((m) => <span key={m.key} class="dc-chip">{m.label} <strong>{countOf(current, m.key)}</strong></span>)}</div>
                )}
              </div>
            );
          })}
          <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Submitting {lead.approvalMode === 'supervisor_review' ? 'sends these stats to your supervisor for approval' : "publishes these stats to the player's Stats page"} and closes the assignment. This cannot be undone.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" disabled={busy} onClick={() => setReview(null)}>Keep tracking</button>
            <button type="button" class="btn btn-primary" disabled={busy} onClick={() => { void submit(review.map((p) => players.find((x) => x.assignmentId === p.assignmentId) ?? p)); }}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Submitting…</> : <><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit stats</>}</button>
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
