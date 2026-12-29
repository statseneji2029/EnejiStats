/**
 * Stats Tracker — mounts the work chosen in Assignments: the club tracker for a whole match,
 * or the player tracker for up to three players of one fixture.
 */
import { useEffect, useState } from 'preact/hooks';
import { isAbortError, trackerApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { errorText, formatDate, formatTime, kickoffOf } from '../lib/format';
import { useDco } from '../state/useDco';
import type { Assignment, Dict, TrackingContext } from '../types';
import { assignmentTitle, fixtureLabel, isTrackable, trackingWindow } from './assignments/logic';
import ClubTracker from './tracker/ClubTracker';
import PlayerTracker from './tracker/PlayerTracker';
import './tracker/tracker.css';

interface Loaded { nonce: number; context: TrackingContext; draft: Dict | null; }

export default function TrackerTab(_props: { active: boolean }) {
  const { uid, data, session, goTab, openTracker, closeTracker, toast } = useDco();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const mounted = session ? data.assignments.filter((a) => session.assignmentIds.includes(a.id)) : [];
  const leadId = session?.assignmentIds[0] ?? '';

  useEffect(() => {
    if (!session || !leadId) { setLoaded(null); return undefined; }
    const controller = new AbortController();
    setError('');
    setLoaded(null);
    Promise.all([
      trackerApi.context(leadId, controller.signal),
      trackerApi.draft(uid, leadId, controller.signal).then((result) => result.draft).catch(() => null),   // a missing draft is not an error
    ]).then(([context, draft]) => { if (!controller.signal.aborted) setLoaded({ nonce: session.nonce, context, draft }); })
      .catch((failure) => { if (!controller.signal.aborted && !isAbortError(failure)) setError(errorText(failure, 'The match could not be loaded.')); });
    return () => controller.abort();
  }, [session?.nonce, leadId, uid, attempt]);

  // Lineups submitted or revised by a club after the tracker opened are pulled in without losing anything.
  const refreshLineups = async () => {
    if (!loaded || refreshing) return;
    setRefreshing(true);
    try {
      const context = await trackerApi.context(leadId);
      setLoaded({ ...loaded, context });
      const count = (['home', 'away'] as const).filter((side) => context.lineups[side]).length;
      toast(count === 2 ? 'Both lineups are loaded.' : count === 1 ? 'One club has submitted its lineup so far.' : 'Neither club has submitted a lineup yet.', count === 2 ? 'success' : 'info');
    } catch (failure) { toast(errorText(failure, 'The lineups could not be refreshed.'), 'error'); } finally { setRefreshing(false); }
  };
  useEffect(() => {
    if (!loaded || session?.mode !== 'club') return undefined;
    const timer = window.setInterval(() => {
      if (document.hidden || (loaded.context.lineups.home && loaded.context.lineups.away)) return;
      trackerApi.context(leadId).then((context) => setLoaded((current) => (current ? { ...current, context } : current))).catch(() => undefined);
    }, 45000);
    return () => window.clearInterval(timer);
  }, [loaded, session?.mode, leadId]);

  if (!session) {
    const ready = data.assignments.filter((a) => isTrackable(a)).sort((a, b) => `${a.matchDate} ${a.matchTime}`.localeCompare(`${b.matchDate} ${b.matchTime}`));
    return (
      <div class="card">
        <div class="card-title"><i class="fas fa-stopwatch" aria-hidden="true"></i> Stats Tracker</div>
        {ready.length === 0 ? (
          <EmptyState icon="fa-stopwatch" title="Nothing to track yet" hint="Accept an assignment first. On match day it can be opened here from 30 minutes before kickoff.">
            <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('assignments')}>Go to Assignments</button>
          </EmptyState>
        ) : (
          <>
            <p class="dc-muted" style="margin-bottom:.75rem;">Choose what to track. To track several players of one match together, select them in Assignments.</p>
            {ready.map((a: Assignment) => {
              const window_ = trackingWindow(a);
              return (
                <div key={a.id} class="dc-row">
                  <span class={`dc-kind dc-kind--${a.kind}`}><i class={`fas ${a.kind === 'club' ? 'fa-shield-halved' : 'fa-person-running'}`} aria-hidden="true"></i></span>
                  <div class="dc-row__main">
                    <div class="dc-row__title">{assignmentTitle(a)}</div>
                    <div class="dc-muted">{a.kind === 'player' ? `${fixtureLabel(a)} · ` : ''}{formatDate(a.matchDate)}{a.matchTime ? ` · ${formatTime(a.matchTime)}` : ''}{window_.open ? '' : ` · ${window_.message}`}</div>
                  </div>
                  <button type="button" class="btn btn-sm btn-primary" disabled={!window_.open} onClick={() => openTracker(a.kind, [a.id])}><i class="fas fa-play" aria-hidden="true"></i> Track</button>
                </div>
              );
            })}
          </>
        )}
      </div>
    );
  }

  if (error) {
    return <div class="card"><EmptyState tone="error" title="The match could not be opened" hint={error} onRetry={() => setAttempt((n) => n + 1)}><button type="button" class="btn btn-outline btn-sm" style="margin-top:.5rem;" onClick={() => { closeTracker(); goTab('assignments'); }}>Back to Assignments</button></EmptyState></div>;
  }
  if (!loaded || loaded.nonce !== session.nonce) return <EnejiLoader label="Opening the tracker…" />;
  if (!mounted.length) {
    return <div class="card"><EmptyState icon="fa-clipboard-question" title="This assignment is no longer available" hint="It may have been cancelled or reassigned."><button type="button" class="btn btn-outline btn-sm" style="margin-top:.5rem;" onClick={() => { closeTracker(); goTab('assignments'); }}>Back to Assignments</button></EmptyState></div>;
  }
  // The scheduled kick-off: the server's reading first, then the fixture's own date and time. The match clock stays locked until then.
  const facts = loaded.context.match;
  const fromServer = loaded.context.kickoff_at ? Date.parse(loaded.context.kickoff_at) : NaN;
  const kickoffAt = Number.isFinite(fromServer) ? fromServer
    : mounted[0].kickoffAt ?? ((facts.match_time || mounted[0].matchTime) ? kickoffOf(facts.match_date || mounted[0].matchDate, facts.match_time || mounted[0].matchTime)?.getTime() ?? null : null);
  const kickoffLabel = formatTime(facts.match_time || mounted[0].matchTime);
  return session.mode === 'club'
    ? <ClubTracker key={session.nonce} context={loaded.context} assignment={mounted[0]} draft={loaded.draft} onRefreshLineups={() => { void refreshLineups(); }} refreshing={refreshing} kickoffAt={kickoffAt} kickoffLabel={kickoffLabel} />
    : <PlayerTracker key={session.nonce} context={loaded.context} assignments={session.assignmentIds.map((id) => mounted.find((a) => a.id === id)).filter((a): a is Assignment => !!a)} draft={loaded.draft} kickoffAt={kickoffAt} kickoffLabel={kickoffLabel} />;
}
