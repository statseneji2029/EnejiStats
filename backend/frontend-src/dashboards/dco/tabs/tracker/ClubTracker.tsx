/**
 * ClubTracker — tracks a whole match for both teams.
 *
 * Goals, assists, cards and substitutions are tied to players from the lineups the clubs
 * submitted; every other button is a team count. Everything on screen is derived from the
 * event list (see clubEngine.ts), which is also what is published live and submitted.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { trackerApi } from '../../api';
import ModalDrawer from '../../components/ModalDrawer';
import { errorText, uid as newId } from '../../lib/format';
import { useDco } from '../../state/useDco';
import type { Assignment, ClubEvent, Dict, LineupPlayer, PossessionSwitch, Side, TrackingContext } from '../../types';
import ChoiceMatrix from './ChoiceMatrix';
import ClockBar from './ClockBar';
import {
  SIDES, buildEvent, clearLocal, clubPayload, firstConflict, livePayload, loadLocal, outcomeCounts, playerLines, possessionOf, readGps, rejectReason,
  rosterState, saveLocal, scoreOf, stateFromDraft, storageKey, teamCounts, yellowsOf, type ClubState, type EventInput, type PlayerLine,
} from './clubEngine';
import { CLUB_METRICS, CLUB_SECTIONS, PLAYER_ATTRIBUTED, type Metric } from './metrics';
import { INITIAL_CLOCK, matchSeconds, minuteLabel, useMatchClock } from './useMatchClock';

type Step = 'team' | 'detail' | 'player' | 'assist' | 'off' | 'on';
interface Flow { key: string; step: Step; team?: Side; outcome?: string | null; type?: string | null; player?: LineupPlayer; playerOff?: LineupPlayer; }
type SyncState = 'idle' | 'saving' | 'synced' | 'offline';

const shirt = (p: LineupPlayer) => `${p.jersey_number ? `${p.jersey_number} · ` : ''}${p.player_name}`;

function SquadColumn({ side, name, lines, hasLineup }: { side: Side; name: string; lines: PlayerLine[]; hasLineup: boolean }) {
  const groups: [string, PlayerLine['state']][] = [['On the field', 'field'], ['Bench', 'bench'], ['Off', 'off']];
  return (
    <div class={`tk-squad tk-squad--${side}`}>
      <div class="tk-squad__head"><strong>{name}</strong>{hasLineup ? <span class="badge badge-green">{lines.filter((l) => l.state === 'field').length} on field</span> : <span class="badge badge-red">No lineup</span>}</div>
      {!hasLineup ? <p class="dc-muted">This club has not submitted a lineup. Its goals, assists and cards are counted for the team only, and substitutions cannot be recorded.</p>
        : groups.map(([title, state]) => {
          const rows = lines.filter((l) => l.state === state);
          return rows.length ? (
            <div key={state}>
              <div class="tk-squad__label">{title} ({rows.length})</div>
              <ul class="tk-squad__list">
                {rows.map(({ player, goals, assists, yellow, red, on, off }) => (
                  <li key={player.player_id}>
                    <span class={`dc-shirt ${state === 'field' ? '' : 'dc-shirt--sub'}`}>{player.jersey_number || '–'}</span>
                    <span class="tk-squad__name">{player.player_name}</span>
                    <span class="tk-squad__marks">
                      {goals ? <span title={`${goals} goal(s)`}><i class="fas fa-futbol" aria-hidden="true"></i>{goals > 1 ? goals : ''}<span class="sr-only"> {goals} goals</span></span> : null}
                      {assists ? <span title={`${assists} assist(s)`}><i class="fas fa-hands-helping" aria-hidden="true"></i>{assists > 1 ? assists : ''}<span class="sr-only"> {assists} assists</span></span> : null}
                      {yellow && !red ? <span class="tk-card tk-card--yellow" title="Yellow card"><span class="sr-only">Yellow card</span></span> : null}
                      {red ? <span class="tk-card tk-card--red" title="Sent off"><span class="sr-only">Sent off</span></span> : null}
                      {on ? <span class="tk-in" title={`On at ${on}'`}><i class="fas fa-arrow-up" aria-hidden="true"></i>{on}'</span> : null}
                      {off ? <span class="tk-out" title={`Off at ${off}'`}><i class="fas fa-arrow-down" aria-hidden="true"></i>{off}'</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null;
        })}
    </div>
  );
}

export interface ClubTrackerProps { context: TrackingContext; assignment: Assignment; draft: Dict | null; onRefreshLineups: () => void; refreshing: boolean; kickoffAt: number | null; kickoffLabel: string; }

export default function ClubTracker({ context, assignment, draft, onRefreshLineups, refreshing, kickoffAt, kickoffLabel }: ClubTrackerProps) {
  const { uid, toast, reload, closeTracker, goTab, setTrackerBusy } = useDco();
  const key = storageKey(uid, 'club', [assignment.id]);
  const restored = useMemo<ClubState | null>(() => loadLocal<ClubState>(key) ?? stateFromDraft(draft), [key]);
  const clock = useMatchClock(restored?.clock ?? INITIAL_CLOCK);
  const [events, setEvents] = useState<ClubEvent[]>(restored?.events ?? []);
  const [switches, setSwitches] = useState<PossessionSwitch[]>(restored?.switches ?? []);
  const [redo, setRedo] = useState<ClubEvent[][]>([]);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [review, setReview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sync, setSync] = useState<SyncState>('idle');
  const [squadOpen, setSquadOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const submissionId = useRef(newId());
  const submitted = useRef(false);
  const dirtyDraft = useRef(false);
  const geo = useRef<Dict>({});
  const [presence, setPresence] = useState('');

  const lineups = context.lineups;
  const names: Record<Side, string> = { home: context.match.home_team || assignment.homeTeam || 'Home', away: context.match.away_team || assignment.awayTeam || 'Away' };
  const roster = useMemo(() => rosterState(lineups, events), [lineups, events]);
  const counts = useMemo(() => teamCounts(events), [events]);
  const results = useMemo(() => outcomeCounts(events), [events]);
  const score = useMemo(() => scoreOf(events), [events]);
  const lines = useMemo(() => playerLines(lineups, events, roster), [lineups, events, roster]);
  const possession = possessionOf(events, switches, matchSeconds(clock.period, clock.seconds));
  const state = useRef<ClubState>({ events, switches, clock: clock.snapshot });
  state.current = { events, switches, clock: clock.snapshot };

  useEffect(() => { if (restored && (restored.events.length || restored.clock.phase !== 'pre')) toast('Your saved match was restored.', 'info'); }, []);
  useEffect(() => { void readGps().then((fix) => { if (fix) geo.current = fix; }); }, []);
  useEffect(() => { setTrackerBusy(clock.started && !submitted.current); return () => setTrackerBusy(false); }, [clock.started, setTrackerBusy]);

  // Venue presence: one fix a minute, so the supervisor can see the officer is at the ground.
  useEffect(() => {
    const ping = async () => {
      const fix = await readGps();
      if (!fix) { setPresence('Location is off — turn it on so your presence at the venue is recorded.'); return; }
      geo.current = fix;
      try {
        const result = await trackerApi.presence(uid, { assignment_id: assignment.id, ...fix });
        setPresence(result.inside ? `At ${result.venue_name} · ${Math.floor((result.on_site_s || 0) / 60)} min recorded` : `${result.distance_m} m from ${result.venue_name}`);
      } catch (error) { setPresence(errorText(error, '')); }
    };
    void ping();
    const timer = window.setInterval(() => { if (!document.hidden && !submitted.current) void ping(); }, 60000);
    return () => window.clearInterval(timer);
  }, [uid, assignment.id]);

  /* ── Publishing: local copy at once, live feed within a second, server draft every 20 s ── */
  const publish = useCallback(async () => {
    if (submitted.current || state.current.clock.phase === 'pre') return;
    setSync('saving');
    try { await trackerApi.live(uid, livePayload(context, assignment, state.current)); setSync('synced'); }
    catch { setSync('offline'); }
  }, [uid, context, assignment]);

  useEffect(() => {
    if (submitted.current) return undefined;
    saveLocal(key, state.current);
    dirtyDraft.current = true;
    const timer = window.setTimeout(() => { void publish(); }, 900);
    return () => window.clearTimeout(timer);
  }, [events, switches, clock.snapshot, key, publish]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (submitted.current || state.current.clock.phase === 'pre') return;
      void publish();      // keeps viewers' clocks in step and retries after a dropped connection
      if (dirtyDraft.current) {
        dirtyDraft.current = false;
        trackerApi.saveDraft(uid, clubPayload('draft', uid, context, assignment, state.current)).catch(() => { dirtyDraft.current = true; });
      }
    }, 20000);
    return () => window.clearInterval(timer);
  }, [uid, context, assignment, publish]);

  /* ── Recording ── */
  const commit = (inputs: EventInput[]) => {
    const added: ClubEvent[] = [];
    let working = events;
    for (const input of inputs) {
      const event = buildEvent(input, names[input.team], clock.snapshot);
      const reason = rejectReason(working, rosterState(lineups, working), event);
      if (reason) { toast(reason, 'warning'); break; }
      added.push(event);
      working = [...working, event];
    }
    if (!added.length) return;
    setEvents(working);
    setRedo([]);
    setFlow(null);
    const first = added[0];
    toast(`${first.metricLabel}${first.player_name ? ` · ${first.player_name}` : first.player_on_name ? ` · ${first.player_on_name} on for ${first.player_off_name}` : ''} — ${names[first.team]} ${minuteLabel(first.period, first.periodSeconds)}`, 'success', 2200);
  };

  const openMetric = (metric: Metric) => {
    if (!clock.inPlay) { toast(clock.phase === 'pre' ? 'Kick off before recording actions.' : clock.phase === 'half_time' ? 'Start the second half before recording actions.' : 'The match has ended.', 'warning'); return; }
    setFlow({ key: metric.key, step: 'team' });
  };
  const afterType = (next: Flow) => {
    const team = next.team!;
    if (PLAYER_ATTRIBUTED.has(next.key) && roster[team].hasLineup) { setFlow({ ...next, step: 'player' }); return; }
    commit([{ team, key: next.key, type: next.type ?? null, outcome: next.outcome ?? null }]);
  };
  const chooseTeam = (team: Side) => {
    if (!flow) return;
    const metric = CLUB_METRICS[flow.key];
    if (flow.key === 'substitutions') {
      if (!roster[team].hasLineup) { toast(`${names[team]} has not submitted a lineup, so its substitutions cannot be recorded.`, 'warning'); return; }
      if (!roster[team].bench.length) { toast(`${names[team]} has no substitutes left on the bench.`, 'warning'); return; }
      setFlow({ ...flow, team, type: 'substitution', step: 'off' });
      return;
    }
    // One screen for the result and the type: a green tick or a red cross next to each type.
    if (metric.outcomes?.length || metric.types.length > 1) { setFlow({ ...flow, team, step: 'detail' }); return; }
    afterType({ ...flow, team, type: metric.types[0][0] });
  };
  const chooseDetail = (outcome: string | null, type: string) => { if (flow) afterType({ ...flow, outcome, type }); };
  const choosePlayer = (player: LineupPlayer) => {
    if (!flow?.team) return;
    if (flow.key === 'goals' && flow.type !== 'penalty') { setFlow({ ...flow, player, step: 'assist' }); return; }
    let type = flow.type ?? null;
    if (flow.key === 'cards' && type === 'yellow' && yellowsOf(events, flow.team, player.player_id) >= 1) type = 'second_yellow';
    commit([{ team: flow.team, key: flow.key, type, outcome: null, player }]);
    if (type === 'second_yellow') toast(`Second yellow — ${player.player_name} is sent off.`, 'warning', 5000);
  };
  const chooseAssist = (assistant: LineupPlayer | null) => {
    if (!flow?.team || !flow.player) return;
    const goal: EventInput = { team: flow.team, key: 'goals', type: flow.type ?? 'shot', outcome: null, player: flow.player };
    commit(assistant ? [goal, { team: flow.team, key: 'assists', type: 'open_play', outcome: null, player: assistant }] : [goal]);
  };

  const removeEvents = (ids: string[], announce: string) => {
    const remaining = events.filter((e) => !ids.includes(e.id));
    const conflict = firstConflict(lineups, remaining);
    if (conflict) { toast(`That cannot be removed yet: "${conflict}" depends on it. Remove the later action first.`, 'warning', 6000); return; }
    setRedo((stack) => [...stack, events.filter((e) => ids.includes(e.id))]);
    setEvents(remaining);
    toast(announce, 'info', 2200);
  };
  /** A goal and the assist recorded with it are undone together. */
  const groupOf = (event: ClubEvent): string[] => {
    const partner = events.find((e) => e.id !== event.id && e.team === event.team && e.recordedAt.slice(0, 19) === event.recordedAt.slice(0, 19) && e.absoluteMatchTime === event.absoluteMatchTime
      && ((event.key === 'goals' && e.key === 'assists') || (event.key === 'assists' && e.key === 'goals')));
    return partner ? [event.id, partner.id] : [event.id];
  };
  const undo = () => { const last = events[events.length - 1]; if (last) removeEvents(groupOf(last), `Undid ${last.metricLabel.toLowerCase()} (${names[last.team]}).`); };
  const redoLast = () => {
    const batch = redo[redo.length - 1];
    if (!batch) return;
    const merged = [...events, ...batch.filter((e) => !events.some((x) => x.id === e.id))];
    if (firstConflict(lineups, merged)) { toast('That action can no longer be restored.', 'warning'); setRedo((stack) => stack.slice(0, -1)); return; }
    setEvents(merged);
    setRedo((stack) => stack.slice(0, -1));
  };
  const hold = (team: Side) => {
    if (!clock.inPlay || possession.currentTeam === team) return;
    const absolute = matchSeconds(clock.period, clock.seconds);
    setSwitches((list) => [...list, { team, period: clock.period, periodSeconds: clock.seconds, matchTime: absolute, absoluteMatchTime: absolute, timestamp: new Date().toISOString() }]);
  };

  /* ── Final whistle ── */
  const fullTime = () => { clock.fullTime(); setReview(true); };
  const submit = async () => {
    if (submitting || submitted.current) return;
    if (!events.length) { toast('Record at least one match action before submitting.', 'warning'); return; }
    setSubmitting(true);
    try {
      const fix = (await readGps(4000)) ?? geo.current;
      const { geo_lat: _lat, geo_lon: _lon, ...submitGeo } = fix as Dict;
      await trackerApi.submit(uid, clubPayload('submit', uid, context, assignment, state.current, submitGeo), submissionId.current);
      submitted.current = true;
      clearLocal(key);
      setTrackerBusy(false);
      await reload(['assignments', 'metrics', 'notifications']);
      toast(`Full time: ${names.home} ${score.home}–${score.away} ${names.away}. The match was submitted${assignment.approvalMode === 'supervisor_review' ? ' for supervisor approval' : ' and published'}.`, 'success', 9000);
      closeTracker();
      goTab('assignments');
    } catch (error) {
      toast(errorText(error, 'The match could not be submitted. Your tracking is safe — try again.'), 'error', 9000);
    } finally { setSubmitting(false); }
  };

  /* ── Rendering ── */
  const metric = flow ? CLUB_METRICS[flow.key] : null;
  const flowTitle = !flow || !metric ? '' : `Record ${metric.label.toLowerCase()}${flow.team ? ` · ${names[flow.team]}` : ''}`;
  const candidates = (): LineupPlayer[] => {
    if (!flow?.team) return [];
    const team = roster[flow.team];
    if (flow.step === 'on') return team.bench;
    if (flow.step === 'assist') return team.onField.filter((p) => p.player_id !== flow.player?.player_id);
    if (flow.step === 'player' && flow.key === 'cards') return [...team.onField, ...team.bench];
    return team.onField;
  };
  const back = () => {
    if (!flow) return;
    const hasDetail = !!metric?.outcomes?.length || (metric?.types.length ?? 0) > 1;
    const previous: Record<Step, Step | null> = { team: null, detail: 'team', player: hasDetail ? 'detail' : 'team', assist: 'player', off: 'team', on: 'off' };
    const step = previous[flow.step];
    if (step) setFlow({ ...flow, step });
  };
  const synced = SIDES.filter((side) => roster[side].complete).length;
  const log = [...events].reverse();

  return (
    <div class="tk">
      <ClockBar title="Club match tracker" meta={[context.match.competition, context.match.venue, context.match.match_date].filter(Boolean).join(' · ')}
        clock={clock} homeTeam={names.home} awayTeam={names.away} home={score.home} away={score.away} kickoffAt={kickoffAt} kickoffLabel={kickoffLabel} onFullTime={fullTime} locked={submitting}
        aside={<>
          <span class={`tk-sync tk-sync--${sync}`} role="status"><i class={`fas ${sync === 'offline' ? 'fa-triangle-exclamation' : sync === 'saving' ? 'fa-spinner fa-spin' : 'fa-tower-broadcast'}`} aria-hidden="true"></i> {sync === 'offline' ? 'Offline — saved here' : sync === 'saving' ? 'Publishing…' : sync === 'synced' ? 'Live' : 'Not live yet'}</span>
          {presence ? <span class="tk-sync" title="Your location against the venue"><i class="fas fa-location-dot" aria-hidden="true"></i> {presence}</span> : null}
        </>}>
        <div class="tk-possession" role="group" aria-label="Possession — tap the team that has the ball">
          <button type="button" class={`tk-possession__btn tk-possession__btn--home ${possession.currentTeam === 'home' ? 'is-active' : ''}`} onClick={() => hold('home')} disabled={!clock.inPlay} aria-pressed={possession.currentTeam === 'home'}>{possession.home}%</button>
          <div class="tk-possession__bar" aria-hidden="true"><span style={`width:${possession.home}%`}></span></div>
          <button type="button" class={`tk-possession__btn tk-possession__btn--away ${possession.currentTeam === 'away' ? 'is-active' : ''}`} onClick={() => hold('away')} disabled={!clock.inPlay} aria-pressed={possession.currentTeam === 'away'}>{possession.away}%</button>
        </div>
        <p class="tk-match__hint">Possession — tap the team that has the ball. The score follows the goals you record.</p>
      </ClockBar>

      <div class="tk-bar">
        <div class="tk-bar__row tk-bar__row--actions">
          <button type="button" class="tk-act" disabled={!events.length} onClick={undo}><i class="fas fa-rotate-left" aria-hidden="true"></i> Undo</button>
          <button type="button" class="tk-act" disabled={!redo.length} onClick={redoLast}><i class="fas fa-rotate-right" aria-hidden="true"></i> Redo</button>
          <button type="button" class="tk-act" disabled={refreshing} onClick={onRefreshLineups}><i class={`fas fa-rotate ${refreshing ? 'fa-spin' : ''}`} aria-hidden="true"></i> Lineups</button>
          <span class={`tk-state ${synced === 2 ? 'tk-state--on' : synced ? 'tk-state--heat' : 'tk-state--off'}`}><i class="fas fa-people-group" aria-hidden="true"></i> {synced === 2 ? 'Both lineups in' : synced ? '1 of 2 lineups in' : 'No lineup yet'}</span>
        </div>
      </div>

      {clock.phase === 'full_time' ? (
        <div class="card tk-final">
          <div><strong>Full time.</strong> Review the match and submit it to publish the result.</div>
          <button type="button" class="btn btn-primary" onClick={() => setReview(true)}><i class="fas fa-paper-plane" aria-hidden="true"></i> Review &amp; submit</button>
        </div>
      ) : null}

      <section class="tk-logcard">
        <button type="button" class="tk-collapse" aria-expanded={squadOpen} onClick={() => setSquadOpen((open) => !open)}>
          <span><i class="fas fa-people-group" aria-hidden="true"></i> Matchday squads</span><i class={`fas fa-chevron-${squadOpen ? 'up' : 'down'}`} aria-hidden="true"></i>
        </button>
        {squadOpen ? <div class="tk-squads">{SIDES.map((side) => <SquadColumn key={side} side={side} name={names[side]} lines={lines[side]} hasLineup={roster[side].hasLineup} />)}</div> : null}
      </section>

      <section class="tk-pad tk-pad--club" aria-label="Match actions">
        <p class="tk-pad__key" aria-hidden="true"><span class="tk-count tk-count--home">{names.home}</span><span class="tk-count tk-count--away">{names.away}</span></p>
        {CLUB_SECTIONS.map((section) => (
          <div class={`tk-group tk-group--${section.id}`} key={section.id}>
            <h3 class="tk-group__title">{section.title}</h3>
            <div class="tk-grid">
              {section.metrics.map((m) => {
                const home = counts.home[m.key] || 0, away = counts.away[m.key] || 0;
                const cell = (side: Side, total: number) => {
                  const result = results[side][m.key];
                  return (
                    <span class={`tk-count tk-count--${side}`}>
                      {m.outcomes ? <><i class="fas fa-check" aria-hidden="true"></i>{result?.ok ?? 0}<i class="fas fa-xmark" aria-hidden="true"></i>{result?.bad ?? 0}</> : total}
                    </span>
                  );
                };
                return (
                  <button type="button" key={m.key} class={`tk-stat ${PLAYER_ATTRIBUTED.has(m.key) ? 'tk-stat--player' : ''} ${flow?.key === m.key ? 'is-open' : ''}`} onClick={() => openMetric(m)}
                    aria-label={`${m.label}. ${names.home} ${home}, ${names.away} ${away}${PLAYER_ATTRIBUTED.has(m.key) ? '. Recorded for a player' : ''}`}>
                    <span class="tk-stat__label">{m.label}{PLAYER_ATTRIBUTED.has(m.key) ? <i class="fas fa-user tk-stat__by" aria-hidden="true" title="Recorded for a player"></i> : null}</span>
                    <span class="tk-stat__val">{cell('home', home)}{cell('away', away)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section class="tk-logcard">
        <button type="button" class="tk-collapse" aria-expanded={logOpen} onClick={() => setLogOpen((open) => !open)}>
          <span><i class="fas fa-list-ol" aria-hidden="true"></i> Match log ({events.length})</span><i class={`fas fa-chevron-${logOpen ? 'up' : 'down'}`} aria-hidden="true"></i>
        </button>
        {logOpen ? (log.length === 0 ? <p class="dc-muted">Nothing recorded yet. Kick off, then tap an action as it happens.</p> : (
          <ol class="tk-log">
            {log.slice(0, 60).map((e) => (
              <li key={e.id} class={`tk-log__item tk-log__item--${e.team}`}>
                <span class="tk-log__minute">{minuteLabel(e.period, e.periodSeconds)}</span>
                <span class="tk-log__main"><strong>{e.metricLabel}</strong> · {names[e.team]}
                  <span class="tk-log__detail">{[e.player_name, e.player_on_name ? `${e.player_on_name} on, ${e.player_off_name} off` : '', e.outcomeLabel, e.key === 'substitutions' ? '' : e.typeLabel].filter(Boolean).join(' · ')}</span>
                </span>
                <button type="button" class="tk-log__remove" aria-label={`Remove ${e.metricLabel} at ${e.matchClock}`} onClick={() => removeEvents(groupOf(e), `${e.metricLabel} removed.`)}><i class="fas fa-xmark" aria-hidden="true"></i></button>
              </li>
            ))}
          </ol>
        )) : null}
        {logOpen && log.length > 60 ? <p class="dc-muted">Showing the latest 60 of {log.length} actions.</p> : null}
      </section>

      {flow && metric ? (
        <ModalDrawer title={flowTitle} onClose={() => setFlow(null)} width={520}>
          <div class="tk-flow__trail">
            {flow.outcome ? <span class="dc-chip">{metric.outcomes?.find(([k]) => k === flow.outcome)?.[1]}</span> : null}
            {flow.type && metric.types.length > 1 ? <span class="dc-chip">{metric.types.find(([k]) => k === flow.type)?.[1]}</span> : null}
            {flow.player ? <span class="dc-chip">{flow.player.player_name}</span> : null}
            {flow.playerOff ? <span class="dc-chip">Off: {flow.playerOff.player_name}</span> : null}
          </div>
          {flow.step === 'team' ? (
            <><div class="tk-flow__label">Which team?</div>
              <div class="tk-choices tk-choices--teams">{SIDES.map((side) => <button type="button" key={side} class={`tk-choice tk-choice--${side}`} data-autofocus={side === (possession.currentTeam ?? 'home') ? true : undefined} onClick={() => chooseTeam(side)}><small>{side === 'home' ? 'Home' : 'Away'}{possession.currentTeam === side ? ' · in possession' : ''}</small>{names[side]}</button>)}</div></>
          ) : null}
          {flow.step === 'detail' ? (
            <><div class="tk-flow__label">{metric.outcomes ? 'Tap the result next to the type' : 'Type'}</div><ChoiceMatrix metric={metric} onPick={chooseDetail} /></>
          ) : null}
          {flow.step === 'player' || flow.step === 'off' || flow.step === 'on' || flow.step === 'assist' ? (
            <>
              <div class="tk-flow__label">{flow.step === 'off' ? 'Player going off' : flow.step === 'on' ? 'Substitute coming on' : flow.step === 'assist' ? 'Who assisted the goal?' : flow.key === 'cards' ? 'Player shown the card' : flow.key === 'goals' ? 'Goal scorer' : 'Player'}</div>
              <div class="tk-choices tk-choices--players">
                {candidates().map((p) => (
                  <button type="button" key={p.player_id} class="tk-choice tk-choice--player" onClick={() => {
                    if (flow.step === 'off') setFlow({ ...flow, playerOff: p, step: 'on' });
                    else if (flow.step === 'on') commit([{ team: flow.team!, key: 'substitutions', type: 'substitution', outcome: null, playerOn: p, playerOff: flow.playerOff }]);
                    else if (flow.step === 'assist') chooseAssist(p);
                    else choosePlayer(p);
                  }}><span class="dc-shirt">{p.jersey_number || '–'}</span><span>{p.player_name}<small>{p.position}{flow.key === 'cards' && yellowsOf(events, flow.team!, p.player_id) ? ' · booked' : ''}</small></span></button>
                ))}
                {flow.step === 'assist' ? <button type="button" class="tk-choice tk-choice--muted" onClick={() => chooseAssist(null)}>No assist</button> : null}
              </div>
              {!candidates().length && flow.step !== 'assist' ? <p class="dc-muted">No eligible player. Check the lineup.</p> : null}
            </>
          ) : null}
          <div class="btn-row">
            {flow.step !== 'team' ? <button type="button" class="btn btn-outline" onClick={back}><i class="fas fa-arrow-left" aria-hidden="true"></i> Back</button> : null}
            <button type="button" class="btn btn-outline" onClick={() => setFlow(null)}>Cancel</button>
          </div>
        </ModalDrawer>
      ) : null}

      {review ? (
        <ModalDrawer title={<><i class="fas fa-flag-checkered" aria-hidden="true"></i> Full-time review</>} onClose={() => { if (!submitting) setReview(false); }} width={760} dismissOnBackdrop={false}>
          <div class="tk-review__score"><span>{names.home}</span><strong>{score.home} – {score.away}</strong><span>{names.away}</span></div>
          <div class="table-scroll">
            <table class="dc-table">
              <caption class="sr-only">Team totals</caption>
              <thead><tr><th scope="col">{names.home}</th><th scope="col">Statistic</th><th scope="col">{names.away}</th></tr></thead>
              <tbody>
                <tr><td>{possession.home}%</td><th scope="row">Possession</th><td>{possession.away}%</td></tr>
                {CLUB_SECTIONS.flatMap((s) => s.metrics).map((m) => <tr key={m.key}><td>{counts.home[m.key] || 0}</td><th scope="row">{/s$/.test(m.label) ? `${m.label}es` : `${m.label}s`}</th><td>{counts.away[m.key] || 0}</td></tr>)}
              </tbody>
            </table>
          </div>
          {SIDES.map((side) => {
            const credited = lines[side].filter((l) => l.goals || l.assists || l.yellow || l.red || l.on || l.off);
            return (
              <div key={side} class="tk-review__team">
                <h4>{names[side]} — player records</h4>
                {!roster[side].hasLineup ? <p class="dc-muted">No lineup was submitted, so nothing is credited to individual players of this team.</p>
                  : credited.length === 0 ? <p class="dc-muted">Appearances only — no goals, assists, cards or substitutions.</p>
                  : <ul class="tk-review__list">{credited.map((l) => <li key={l.player.player_id}><strong>{shirt(l.player)}</strong> — {[l.goals ? `${l.goals} goal${l.goals > 1 ? 's' : ''}` : '', l.assists ? `${l.assists} assist${l.assists > 1 ? 's' : ''}` : '', l.red ? 'sent off' : l.yellow ? 'yellow card' : '', l.on ? `on ${l.on}'` : '', l.off ? `off ${l.off}'` : ''].filter(Boolean).join(', ')}</li>)}</ul>}
              </div>
            );
          })}
          <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Submitting publishes the final score to Livescore and the match report, updates both clubs' and every lineup player's stats, and notifies them{assignment.approvalMode === 'supervisor_review' ? ' once your supervisor approves' : ''}. This cannot be undone.</p>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" disabled={submitting} onClick={() => setReview(false)}>Keep editing</button>
            <button type="button" class="btn btn-primary" disabled={submitting || !events.length} onClick={() => { void submit(); }}>{submitting ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Submitting…</> : <><i class="fas fa-paper-plane" aria-hidden="true"></i> Submit final result</>}</button>
          </div>
        </ModalDrawer>
      ) : null}
    </div>
  );
}
