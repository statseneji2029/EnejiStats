/** Matches & Assignments — the supervisor's fixtures, their coverage, and every assignment. */
import { useEffect, useState } from 'preact/hooks';
import CataloguePicker from '../components/CataloguePicker';
import { operationsApi, teamApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ModalDrawer from '../components/ModalDrawer';
import { SectionHead, Stale, Tag } from '../components/Shared';
import SubTabs from '../components/SubTabs';
import { errorText, fixtureName, formatDate, formatTime, parse, place, plural } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useSupervisor } from '../state/useSupervisor';
import type { MatchCard } from '../types';
import AllAssignments from './matches/AllAssignments';
import MatchDetail from './matches/MatchDetail';
import Countdown from '../components/Countdown';

type View = 'matches' | 'all';
type When = 'upcoming' | 'past';
const SPAN = 5 * 3600 * 1000;

function UnlistedForm({ onClose }: { onClose: () => void }) {
  const { uid, toast, refresh } = useSupervisor();
  const team = useLoad((signal) => teamApi.list(uid, signal), [uid], true);
  const [form, setForm] = useState<Record<string, string>>({ dco_id: '', home_team: '', away_team: '', match_date: '', match_time: '', venue: '', venue_state: '', venue_lga: '', venue_country: '', competition: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: string) => (event: Event) => setForm((f) => ({ ...f, [key]: (event.target as HTMLInputElement).value }));
  const field = (key: string, label: string, type = 'text', required = false, max = 120) => (
    <div class="form-group">
      <label for={`sv-un-${key}`}>{label}{required ? ' *' : ''}</label>
      <input id={`sv-un-${key}`} type={type} required={required} maxLength={max} value={form[key]} onInput={set(key)} />
    </div>
  );
  const submit = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await operationsApi.createUnlisted(uid, form);
      toast('Assignment sent to the officer', 'success');
      refresh(['assignments', 'monitoring']);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalDrawer title="Match not in the Match Centre" onClose={onClose} width={600}>
      <p class="info-note">Use this only when the fixture is missing from your match list. The admin is told about it.</p>
      <form onSubmit={submit}>
        <div class="form-group">
          <label for="sv-un-dco">Officer *</label>
          <select id="sv-un-dco" required value={form.dco_id} onChange={set('dco_id')}>
            <option value="">{team.loading && !team.data ? 'Loading your team…' : 'Choose an officer'}</option>
            {(team.data ?? []).map((o) => <option key={o.id} value={o.id} disabled={o.active === false}>{o.name}{o.available === false ? ' (unavailable)' : ''}</option>)}
          </select>
          {team.data && !team.data.length ? <p class="sv-reason">Add an officer to your team first.</p> : null}
        </div>
        <div class="form-row">{field('home_team', 'Home team', 'text', true)}{field('away_team', 'Away team', 'text', true)}</div>
        <div class="form-row">{field('match_date', 'Date', 'date', true, 10)}{field('match_time', 'Kickoff (Nigeria time)', 'time', true, 5)}</div>
        <div class="form-row">{field('venue', 'Venue', 'text', false, 160)}<div class="form-group"><CataloguePicker kind="competition" id="sv-un-competition" label="Competition" value={form.competition} onPick={(name) => setForm((current) => ({ ...current, competition: name }))} /></div></div>
        <div class="form-row">{field('venue_state', 'State', 'text', false, 80)}{field('venue_lga', 'LGA', 'text', false, 80)}{field('venue_country', 'Country', 'text', false, 80)}</div>
        <div class="form-group"><label for="sv-un-notes">Instructions</label><textarea id="sv-un-notes" rows={2} maxLength={500} value={form.notes} onInput={set('notes')} /></div>
        {error ? <p class="sv-reason" role="alert">{error}</p> : null}
        <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send assignment'}</button>
      </form>
    </ModalDrawer>
  );
}

function MatchList({ active, onOpen }: { active: boolean; onOpen: (id: string) => void }) {
  const { uid, versions } = useSupervisor();
  const list = useLoad((signal) => operationsApi.matches(uid, signal), [uid, versions.matches, versions.assignments], active);
  const [when, setWhen] = useState<When>('upcoming');
  const [query, setQuery] = useState('');
  if (!list.data) {
    if (list.error) return <div class="card"><EmptyState tone="error" title="Matches could not be loaded" hint={list.error} onRetry={list.reload} /></div>;
    return <EnejiLoader label="Loading matches…" />;
  }
  const isPast = (m: MatchCard) => {
    const kickoff = parse(m.kickoff)?.getTime();
    return m.status.toLowerCase().startsWith('cancel') || m.status.toLowerCase() === 'completed' || (!!kickoff && kickoff + SPAN < Date.now());
  };
  const needle = query.trim().toLowerCase();
  const all = list.data.matches;
  const rows = all.filter((m) => (when === 'past') === isPast(m) && (!needle || [fixtureName(m), m.venue, m.venue_state, m.competition].join(' ').toLowerCase().includes(needle)))
    .sort((a, b) => (when === 'past' ? -1 : 1) * String(a.kickoff ?? '9').localeCompare(String(b.kickoff ?? '9')));

  return (
    <>
      {list.error ? <Stale error={list.error} onRetry={list.reload} /> : null}
      <div class="card">
        <div class="sv-filters">
          <input type="search" placeholder="Search team, venue or competition" aria-label="Search matches" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
          <SubTabs<When> label="When" active={when} onChange={setWhen} items={[
            { id: 'upcoming', label: `Upcoming (${all.filter((m) => !isPast(m)).length})` },
            { id: 'past', label: `Past (${all.filter(isPast).length})` },
          ]} />
        </div>
      </div>
      {rows.length === 0 ? (
        <div class="card"><EmptyState icon="fa-calendar-xmark" title={needle ? 'No match found' : when === 'upcoming' ? 'No upcoming matches' : 'No past matches'}
          hint={needle || when === 'past' ? undefined : 'Matches the admin puts under you appear here as soon as they are created.'} /></div>
      ) : (
        <div class="sv-match-grid">
          {rows.map((match) => {
            const c = match.coverage;
            return (
              <button type="button" class="card sv-match" key={match.match_id} onClick={() => onOpen(match.match_id)}>
                <span class="sv-match__top">
                  <span><i class="fas fa-calendar" aria-hidden="true"></i> {formatDate(match.match_date)} · {formatTime(match.match_time) || 'Time not set'}</span>
                  {match.status.toLowerCase().startsWith('cancel') ? <Tag tone="red">Cancelled</Tag> : match.status.toLowerCase() === 'completed' ? <Tag tone="green">Completed</Tag> : null}
                </span>
                <strong class="sv-match__name">{fixtureName(match)}</strong>
                {match.kickoff && !match.status.toLowerCase().startsWith('cancel') && match.status.toLowerCase() !== 'completed' && new Date(match.kickoff).getTime() > Date.now()
                  ? <span class="countdown-row"><Countdown to={match.kickoff} compact label={c?.waiting ? `${c.waiting} waiting · assign within` : 'Kick-off in'} doneLabel="Kicked off" title={c?.waiting ? 'Requests are waiting for an officer' : 'Kick-off'} detail={c?.waiting ? 'Assign an officer now: they must accept at least 2 hours before kick-off, and a request with no officer at kick-off is cancelled and refunded.' : 'Every request on this match has an officer. Officers are due at the venue 30 minutes before kick-off and the match clock unlocks at kick-off.'} /></span> : null}
                <span class="sv-muted">{place(match.venue, match.venue_state, match.venue_country) || 'Venue not set'}</span>
                {match.competition ? <span class="sv-muted">{match.competition}</span> : null}
                {c ? (
                  <span class="sv-chips">
                    {c.officers ? <Tag tone="green" icon="fa-user-check">{plural(c.officers, 'officer')}</Tag> : <Tag tone="red" icon="fa-user-slash">No officer</Tag>}
                    {c.standby ? <Tag tone="amber">{c.standby} standby</Tag> : null}
                    {c.team_covered ? <Tag tone="blue">Team covered</Tag> : null}
                    {c.players ? <Tag tone="blue">{plural(c.players, 'player')} covered</Tag> : null}
                    {c.waiting ? <Tag tone="red" icon="fa-user-plus">{c.waiting} need an officer</Tag> : null}
                    <Tag tone={c.lineups === 2 ? 'green' : 'grey'} icon="fa-list-ol">{c.lineups}/2 lineups</Tag>
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

export default function MatchesTab({ active }: { active: boolean }) {
  const { requested } = useSupervisor();
  const [view, setView] = useState<View>('matches');
  const [matchId, setMatchId] = useState('');
  const [status, setStatus] = useState({ value: '', nonce: 0 });
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (requested?.tab !== 'matches') return;
    const [kind, ...rest] = requested.view.split(':');
    const arg = rest.join(':');
    if (kind === 'match' && arg) { setView('matches'); setMatchId(arg); }
    else if (kind === 'all') { setView('all'); setMatchId(''); setStatus((s) => ({ value: arg, nonce: s.nonce + 1 })); }
  }, [requested?.nonce]);

  const open = (id: string) => { setView('matches'); setMatchId(id); window.scrollTo({ top: 0 }); };

  return (
    <>
      <SectionHead icon="fa-futbol" title="Matches & Assignments">
        <button type="button" class="btn btn-outline btn-sm" onClick={() => setAdding(true)}><i class="fas fa-plus" aria-hidden="true"></i> Unlisted match</button>
      </SectionHead>
      <SubTabs<View> label="View" active={view} onChange={(next) => { setView(next); if (next === 'matches') setMatchId(''); }} items={[
        { id: 'matches', label: 'Matches', icon: 'fa-futbol' },
        { id: 'all', label: 'All assignments', icon: 'fa-clipboard-list' },
      ]} />
      {view === 'all' ? <AllAssignments key={status.nonce} active={active} initialStatus={status.value} onOpenMatch={open} />
        : matchId ? <MatchDetail matchId={matchId} active={active} onBack={() => setMatchId('')} />
          : <MatchList active={active} onOpen={open} />}
      {adding ? <UnlistedForm onClose={() => setAdding(false)} /> : null}
    </>
  );
}
