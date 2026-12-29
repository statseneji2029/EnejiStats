/**
 * Assignments — everything the admin has assigned to this officer, grouped by fixture.
 * A whole-match (club) assignment opens the club tracker; up to three accepted players of
 * the same fixture can be mounted on the player tracker together.
 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { trackerApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import { errorText, formatDate, formatTime } from '../lib/format';
import { useDco } from '../state/useDco';
import type { Assignment } from '../types';
import AssignmentCard from './assignments/AssignmentCard';
import LineupSheet from './assignments/LineupSheet';
import { countAssignments, fixtureKey, fixtureLabel, isOpen, isTrackable, trackingWindow } from './assignments/logic';
import { readGps } from './tracker/clubEngine';

type Filter = 'open' | 'awaiting' | 'ready' | 'done' | 'all';
const FILTERS: [Filter, string][] = [['open', 'Open'], ['awaiting', 'Awaiting response'], ['ready', 'Ready to track'], ['done', 'Submitted'], ['all', 'All']];
const MAX_PLAYERS = 3;
const matches = (a: Assignment, filter: Filter): boolean =>
  filter === 'all' ? true : filter === 'open' ? isOpen(a) : filter === 'awaiting' ? a.status === 'assigned'
    : filter === 'ready' ? isTrackable(a) : a.status === 'completed' || a.status === 'pending_approval';

export default function AssignmentsTab({ active }: { active: boolean }) {
  const { uid, data, failed, reload, toast, openTracker, session } = useDco();
  const [filter, setFilter] = useState<Filter>('open');
  const [busyId, setBusyId] = useState('');
  const [checkingId, setCheckingId] = useState('');
  const [declining, setDeclining] = useState<Assignment | null>(null);
  const [lineupFor, setLineupFor] = useState<Assignment | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [, tick] = useState(0);
  const assignments = data.assignments;
  const counts = useMemo(() => countAssignments(assignments), [assignments]);

  // Tracking windows open with the clock, not with a reload.
  useEffect(() => { if (!active) return undefined; const timer = window.setInterval(() => tick((n) => n + 1), 30000); return () => window.clearInterval(timer); }, [active]);
  // A deep link from a notification (?assignment_id= / ?match_id=) shows everything so the card is on screen.
  useEffect(() => { const params = new URLSearchParams(window.location.search); if (params.get('assignment_id') || params.get('match_id')) setFilter('all'); }, []);
  // Selections that are no longer trackable are dropped.
  useEffect(() => { setSelected((ids) => ids.filter((id) => assignments.some((a) => a.id === id && isTrackable(a)))); }, [assignments]);

  const groups = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    assignments.filter((a) => matches(a, filter)).forEach((a) => { const key = fixtureKey(a); map.set(key, [...(map.get(key) ?? []), a]); });
    return [...map.entries()].map(([key, items]) => ({ key, items: items.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'club' ? -1 : 1)) }))
      .sort((x, y) => { const a = x.items[0], b = y.items[0]; const asc = `${a.matchDate} ${a.matchTime}`.localeCompare(`${b.matchDate} ${b.matchTime}`); return filter === 'done' || filter === 'all' ? -asc : asc; });
  }, [assignments, filter]);

  const selectedKey = selected.length ? fixtureKey(assignments.find((a) => a.id === selected[0])!) : '';

  const accept = async (a: Assignment) => {
    if (busyId) return;
    setBusyId(a.id);
    try { await trackerApi.accept(a.id); await reload(['assignments', 'metrics']); toast('Assignment accepted. The admin and the requester have been told.', 'success'); }
    catch (error) { toast(errorText(error, 'The assignment could not be accepted.'), 'error'); await reload(['assignments']); }
    finally { setBusyId(''); }
  };
  const decline = async (reason: string) => {
    const a = declining;
    if (!a || busyId) return;
    setBusyId(a.id);
    try { await trackerApi.decline(a.id, reason); setDeclining(null); await reload(['assignments', 'metrics']); toast('Assignment declined. The admin will assign another officer.', 'success'); }
    catch (error) { toast(errorText(error, 'The assignment could not be declined.'), 'error'); await reload(['assignments']); }
    finally { setBusyId(''); }
  };
  /** Arrival at the venue, confirmed by the phone's location against the registered ground. */
  const checkIn = async (a: Assignment) => {
    if (checkingId) return;
    setCheckingId(a.id);
    try {
      const fix = await readGps();
      if (!fix) { toast('Turn on location and allow access, then check in again.', 'warning', 7000); return; }
      const result = await trackerApi.presence(uid, { assignment_id: a.id, ...fix });
      await reload(['assignments']);
      toast(result.inside ? `You are checked in at ${result.venue_name}.` : `You are ${result.distance_m} m from ${result.venue_name}. Check in again when you are inside the ground.`, result.inside ? 'success' : 'warning', 7000);
    } catch (error) { toast(errorText(error, 'Your location could not be checked.'), 'error', 7000); } finally { setCheckingId(''); }
  };
  const toggle = (a: Assignment) => setSelected((ids) => {
    if (ids.includes(a.id)) return ids.filter((id) => id !== a.id);
    if (ids.length && fixtureKey(a) !== selectedKey) { toast('Players mounted together must be playing in the same match.', 'warning'); return ids; }
    if (ids.length >= MAX_PLAYERS) { toast(`Up to ${MAX_PLAYERS} players can be tracked at once.`, 'warning'); return ids; }
    return [...ids, a.id];
  });
  const track = (a: Assignment) => {
    if (!trackingWindow(a).open) return;
    if (session && !window.confirm('The tracker already has work mounted. Replace it? Anything not saved as a draft will be lost.')) return;
    if (a.kind === 'club') openTracker('club', [a.id]);
    else openTracker('player', selected.includes(a.id) ? selected : [a.id]);
    setSelected([]);
  };

  return (
    <div>
      {declining ? (
        <ConfirmDialog title="Decline this assignment?" danger icon="fa-circle-xmark" confirmLabel="Decline assignment" busy={busyId === declining.id}
          message={`${declining.kind === 'club' ? fixtureLabel(declining) : `${declining.playerName} · ${fixtureLabel(declining)}`} will go back to the admin to be assigned to another officer.`}
          reasonLabel="Why are you declining?" reasonRequired reasonMinLength={5} reasonPlaceholder="e.g. I am not available on that date"
          onConfirm={(reason) => { void decline(reason); }} onCancel={() => setDeclining(null)} />
      ) : null}
      {lineupFor ? <LineupSheet assignment={lineupFor} onClose={() => setLineupFor(null)} /> : null}

      <div class="metrics-grid dc-metrics">
        <div class="metric-card"><div class="metric-val">{counts.total}</div><div class="metric-lbl">Assignments</div></div>
        <div class="metric-card"><div class="metric-val">{counts.awaiting}</div><div class="metric-lbl">Awaiting response</div></div>
        <div class="metric-card"><div class="metric-val">{counts.accepted}</div><div class="metric-lbl">Ready to track</div></div>
        <div class="metric-card"><div class="metric-val">{counts.done}</div><div class="metric-lbl">Submitted</div></div>
      </div>

      <div class="card dc-toolbar">
        <div class="filter-bar" role="group" aria-label="Filter assignments">
          {FILTERS.map(([id, label]) => <button type="button" key={id} class={`filter-btn${filter === id ? ' active' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
        </div>
        <button type="button" class="btn btn-sm btn-outline" onClick={() => { void reload(['assignments']); }}><i class="fas fa-rotate" aria-hidden="true"></i> Refresh</button>
      </div>

      {selected.length ? (
        <div class="dc-selection" role="status">
          <span><strong>{selected.length}</strong> of {MAX_PLAYERS} players selected</span>
          <span class="btn-row">
            <button type="button" class="btn btn-sm btn-outline" onClick={() => setSelected([])}>Clear</button>
            <button type="button" class="btn btn-sm btn-primary" onClick={() => { const a = assignments.find((item) => item.id === selected[0]); if (a) track(a); }}><i class="fas fa-play" aria-hidden="true"></i> Track selected</button>
          </span>
        </div>
      ) : null}

      {failed.includes('assignments') && !assignments.length
        ? <div class="card"><EmptyState tone="error" title="Assignments could not be loaded" onRetry={() => { void reload(['assignments']); }} /></div>
        : groups.length === 0
          ? <div class="card"><EmptyState icon="fa-clipboard-check" title={assignments.length ? 'Nothing in this view' : 'No assignments yet'} hint={assignments.length ? 'Choose another filter to see the rest of your assignments.' : 'When the admin assigns a player or a match to you, it appears here and in your notifications.'} /></div>
          : groups.map(({ key, items }) => {
            const lead = items[0];
            return (
              <section key={key} class="dc-fixture" aria-label={fixtureLabel(lead)}>
                <header class="dc-fixture__head">
                  <h2>{fixtureLabel(lead)}</h2>
                  <div class="dc-fixture__meta">
                    <span><i class="fas fa-calendar" aria-hidden="true"></i> {formatDate(lead.matchDate) || 'Date not set'}</span>
                    {lead.matchTime ? <span><i class="fas fa-clock" aria-hidden="true"></i> {formatTime(lead.matchTime)}</span> : null}
                    {lead.venue ? <span><i class="fas fa-location-dot" aria-hidden="true"></i> {lead.venue}</span> : null}
                    <span>{items.length} assignment{items.length === 1 ? '' : 's'}</span>
                  </div>
                </header>
                {items.map((a) => (
                  <AssignmentCard key={a.id} assignment={a} busy={busyId === a.id} selectable={a.kind === 'player' && isTrackable(a) && items.filter((i) => i.kind === 'player' && isTrackable(i)).length > 1}
                    selected={selected.includes(a.id)} onSelect={() => toggle(a)} onAccept={() => { void accept(a); }} onDecline={() => setDeclining(a)}
                    onTrack={() => track(a)} onLineups={() => setLineupFor(a)}
                    mounted={!!session?.assignmentIds.includes(a.id)} onCheckIn={() => { void checkIn(a); }} checkingIn={checkingId === a.id} />
                ))}
              </section>
            );
          })}
    </div>
  );
}
