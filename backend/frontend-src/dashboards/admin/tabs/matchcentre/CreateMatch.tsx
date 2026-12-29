/** Schedule a match between two registered clubs, with its venue, tracking scope and up to three supervisors. */
import { useEffect, useState } from 'preact/hooks';
import { matchApi, messageOf } from '../../api';
import CataloguePicker from '../../components/CataloguePicker';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Field } from '../../components/ui';
import { human, listOf, personName, pick } from '../../lib/format';
import { useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

export const MAX_SUPERVISORS = 3;
export const TRACKING_OPTIONS = [
  { value: 'no_tracking', label: 'No stats tracking' },
  { value: 'club_only', label: 'Club stats only' },
  { value: 'club_and_players', label: 'Club and player stats' },
  { value: 'player_only', label: 'Player stats only' },
];
const TIMEZONES = ['Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'Africa/Cairo', 'Europe/London', 'UTC'];
const supervisorId = (row: Dict) => String(pick(row, ['id', 'supervisor_id', 'user_id', '_id']));

/** Search box that resolves to one registered club (the server only accepts registered clubs). */
function ClubPicker({ id, label, value, onPick, exclude }: { id: string; label: string; value: Dict | null; onPick: (club: Dict | null) => void; exclude?: string }) {
  const [text, setText] = useState('');
  const term = useDebounced(text.trim(), 300);
  const { data, loading } = useLoad<Dict[]>(async (signal) => listOf<Dict>(await matchApi.clubs(term, signal), ['teams', 'clubs']), [term], term.length >= 2 && !value);
  if (value) {
    return (
      <div class="form-group">
        <label for={id}>{label}<span class="req" aria-hidden="true"> *</span></label>
        <div class="picked"><span><strong>{value.name}</strong><small>{[human(pick(value, ['level', 'club_level'])), value.state].filter(Boolean).join(' · ') || value.id}</small></span>
          <button type="button" id={id} class="btn btn-ghost btn-sm" onClick={() => { onPick(null); setText(''); }}>Change</button></div>
      </div>
    );
  }
  const options = (data ?? []).filter((club) => String(club.id) !== exclude);
  return (
    <div class="form-group picker">
      <label for={id}>{label}<span class="req" aria-hidden="true"> *</span></label>
      <input id={id} type="search" value={text} autoComplete="off" placeholder="Type at least 2 letters of the club name" onInput={(event) => setText(event.currentTarget.value)} />
      {term.length >= 2 ? (
        <ul class="picker__list" role="listbox" aria-label={`${label} results`}>
          {loading && !data ? <li class="picker__note">Searching registered clubs…</li> : options.length ? options.slice(0, 12).map((club) => (
            <li key={club.id}><button type="button" role="option" aria-selected="false" onClick={() => onPick(club)}><strong>{club.name}</strong><small>{[human(pick(club, ['level', 'club_level'])), club.lga || club.city, club.state].filter(Boolean).join(' · ')}</small></button></li>
          )) : <li class="picker__note">No registered club matches “{term}”.</li>}
        </ul>
      ) : null}
    </div>
  );
}

export default function CreateMatch({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { toast } = useAdmin();
  const [home, setHome] = useState<Dict | null>(null);
  const [away, setAway] = useState<Dict | null>(null);
  const [form, setForm] = useState({ match_date: '', match_time: '', match_timezone: 'Africa/Lagos', venue: '', category: '', competition: '', tracking: 'club_only', notes: '' });
  const [supervisors, setSupervisors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const lookups = useLoad(async (signal) => {
    return { supervisors: listOf<Dict>(await matchApi.supervisors(signal), ['supervisors']) };
  }, []);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  // The home club's ground is offered as the venue until the admin types another one.
  useEffect(() => {
    const ground = String(pick(home, ['home_ground', 'stadium', 'venue_name', 'venue'], ''));
    if (ground) setForm((current) => (current.venue ? current : { ...current, venue: ground }));
  }, [home]);

  const noTracking = form.tracking === 'no_tracking';
  const toggleSupervisor = (id: string) => setSupervisors((list) => (list.includes(id) ? list.filter((item) => item !== id) : list.length >= MAX_SUPERVISORS ? list : [...list, id]));

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!home || !away) { toast('Choose both clubs from the registered club list.', 'warning'); return; }
    if (new Date(`${form.match_date}T${form.match_time}`).getTime() <= Date.now()) { toast('The kickoff must be in the future.', 'warning'); return; }
    setBusy(true);
    try {
      await matchApi.create({
        category: form.category.trim() || String(pick(home, ['level', 'club_level'], 'other')), competition: form.competition.trim() || undefined,
        home_team: home.name, away_team: away.name, home_team_id: home.id, away_team_id: away.id,
        match_date: form.match_date, match_time: form.match_time, match_timezone: form.match_timezone,
        venue: form.venue.trim(), venue_name: form.venue.trim(), venue_state: home.state || undefined, venue_lga: home.lga || undefined, venue_country: home.country || undefined,
        tracking_requirement: form.tracking, tracking: !noTracking, notes: form.notes.trim() || undefined, supervisor_ids: noTracking ? [] : supervisors,
      });
      toast(`${home.name} vs ${away.name} scheduled. Both clubs have been notified.`, 'success');
      onCreated();
    } catch (error) {
      toast(messageOf(error), 'error', 8000);
    } finally { setBusy(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-calendar-plus" aria-hidden="true"></i> Schedule a match</>} onClose={onClose} width={720} dismissOnBackdrop={false}>
      <form onSubmit={submit}>
        <div class="form-row">
          <ClubPicker id="cm-home" label="Home club" value={home} onPick={setHome} exclude={away ? String(away.id) : undefined} />
          <ClubPicker id="cm-away" label="Away club" value={away} onPick={setAway} exclude={home ? String(home.id) : undefined} />
          <Field id="cm-date" label="Match date" type="date" value={form.match_date} onChange={set('match_date')} required min={undefined} />
          <Field id="cm-time" label="Kickoff time" type="time" value={form.match_time} onChange={set('match_time')} required />
          <Field id="cm-tz" label="Time zone" value={form.match_timezone} onChange={set('match_timezone')} options={TIMEZONES.map((zone) => ({ value: zone, label: zone }))} />
          <Field id="cm-venue" label="Venue" value={form.venue} onChange={set('venue')} required maxLength={160} placeholder="Stadium or pitch name" />
          <div class="form-group">
            <CataloguePicker kind="level" appliesTo="club" id="cm-category" label="Category (level)" value={form.category} onPick={(name) => set('category')(name)} hint="Left empty, the home club's level is used." />
          </div>
          <div class="form-group">
            <CataloguePicker kind="competition" id="cm-competition" label="Competition" value={form.competition} onPick={(name) => set('competition')(name)} hint="Register new competitions under Settings › Competitions." />
          </div>
          <Field id="cm-tracking" label="Stats tracking" value={form.tracking} onChange={set('tracking')} options={TRACKING_OPTIONS} wide hint={noTracking ? 'No field staff can be assigned to a match without tracking.' : 'A tracking request is created so the match can be assigned to field staff.'} />
        </div>
        {!noTracking ? (
          <fieldset class="checks">
            <legend>Supervisors ({supervisors.length} of {MAX_SUPERVISORS})</legend>
            {lookups.loading ? <span class="ad-muted">Loading supervisors…</span> : (lookups.data?.supervisors ?? []).length ? (lookups.data?.supervisors ?? []).map((row) => {
              const id = supervisorId(row);
              const on = supervisors.includes(id);
              return <label key={id} class="check"><input type="checkbox" checked={on} disabled={!on && supervisors.length >= MAX_SUPERVISORS} onChange={() => toggleSupervisor(id)} /> {personName(row, id)}{row.state ? <small> · {row.state}</small> : null}</label>;
            }) : <span class="ad-muted">No active supervisors are registered.</span>}
          </fieldset>
        ) : null}
        <Field id="cm-notes" label="Notes" value={form.notes} onChange={set('notes')} rows={2} maxLength={500} />
        <div class="btn-row btn-row--end">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy}><Busy busy={busy} idle={<><i class="fas fa-calendar-check" aria-hidden="true"></i> Schedule match</>}>Scheduling…</Busy></button>
        </div>
      </form>
    </ModalDrawer>
  );
}
