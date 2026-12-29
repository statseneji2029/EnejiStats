/** Overview — the officer's profile, availability, today's work and registration totals. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { profileApi } from '../api';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import { errorText, formatDate, formatTime, initials, text, userName, userPhoto } from '../lib/format';
import { useDco } from '../state/useDco';
import { useLoad } from '../state/useLoad';
import { STATUS_LABEL, STATUS_TONE, assignmentTitle, countAssignments, fixtureLabel, isOpen } from './assignments/logic';

const LEVELS = ['Professional', 'Semi-professional', 'Academy', 'University', 'Local'];

function ProfileEditor({ onClose }: { onClose: () => void }) {
  const { data, reload, toast } = useDco();
  const user = data.user ?? {};
  const [form, setForm] = useState({
    full_name: text(user.full_name), phone: text(user.phone), state: text(user.state), lga: text(user.lga), bio: text(user.bio),
    languages: Array.isArray(user.languages) ? user.languages.join(', ') : text(user.languages),
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (event: Event) => setForm((current) => ({ ...current, [key]: (event.currentTarget as HTMLInputElement).value }));

  const pickPhoto = (event: Event) => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (file && !/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { toast('Choose a JPG, PNG, WEBP or GIF image.', 'warning'); return; }
    if (file && file.size > 5 * 1024 * 1024) { toast('The photo must be 5 MB or smaller.', 'warning'); return; }
    setPhoto(file);
  };
  const save = async (event: Event) => {
    event.preventDefault();
    if (busy) return;
    if (!form.full_name.trim()) { toast('Enter your full name.', 'warning'); return; }
    setBusy(true);
    try {
      await profileApi.update({ ...form, photo });
      await reload(['user']);
      toast('Profile updated.', 'success');
      onClose();
    } catch (error) { toast(errorText(error, 'Your profile could not be saved.'), 'error'); } finally { setBusy(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-user-pen" aria-hidden="true"></i> Edit Profile</>} onClose={onClose} width={560}>
      <form onSubmit={save} noValidate>
        <div class="form-row">
          <div class="form-group"><label for="dc-pf-name">Full name</label><input id="dc-pf-name" value={form.full_name} onInput={set('full_name')} maxLength={120} required data-autofocus /></div>
          <div class="form-group"><label for="dc-pf-phone">Phone</label><input id="dc-pf-phone" type="tel" value={form.phone} onInput={set('phone')} maxLength={30} autocomplete="tel" /></div>
        </div>
        <div class="form-row">
          <div class="form-group"><label for="dc-pf-state">State / Region</label><input id="dc-pf-state" value={form.state} onInput={set('state')} maxLength={80} /></div>
          <div class="form-group"><label for="dc-pf-lga">LGA / Local area</label><input id="dc-pf-lga" value={form.lga} onInput={set('lga')} maxLength={80} /></div>
        </div>
        <div class="form-group"><label for="dc-pf-lang">Languages (comma separated)</label><input id="dc-pf-lang" value={form.languages} onInput={set('languages')} maxLength={200} /></div>
        <div class="form-group"><label for="dc-pf-bio">About you</label><textarea id="dc-pf-bio" rows={3} value={form.bio} onInput={set('bio')} maxLength={600}></textarea></div>
        <div class="form-group">
          <label for="dc-pf-photo">Profile photo (JPG, PNG, WEBP or GIF · up to 5 MB)</label>
          <input id="dc-pf-photo" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={pickPhoto} />
          {photo ? <div class="dc-muted">{photo.name}</div> : null}
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Saving…</> : 'Save changes'}</button>
        </div>
      </form>
    </ModalDrawer>
  );
}

export default function OverviewTab({ active }: { active: boolean }) {
  const { data, failed, reload, toast, goTab, openTracker } = useDco();
  const user = data.user;
  const [editing, setEditing] = useState(false);
  const [toggling, setToggling] = useState(false);
  const registrations = useLoad((signal) => profileApi.registrationStats(signal), [], true);
  const wasActive = useRef(active);
  useEffect(() => { if (active && !wasActive.current) registrations.reload(); wasActive.current = active; }, [active]);

  const counts = useMemo(() => countAssignments(data.assignments), [data.assignments]);
  const upcoming = useMemo(() => data.assignments.filter(isOpen)
    .sort((a, b) => `${a.matchDate} ${a.matchTime}`.localeCompare(`${b.matchDate} ${b.matchTime}`)).slice(0, 5), [data.assignments]);
  const name = userName(user);
  const photo = userPhoto(user);
  const available = user?.is_available !== false;
  const metrics = data.metrics;

  const toggleAvailability = async () => {
    if (toggling) return;
    setToggling(true);
    try {
      const result = await profileApi.availability(!available);
      await reload(['user']);
      toast(result.is_available ? 'You are available for new assignments.' : 'You will not receive new assignments until you switch back.', 'success');
    } catch (error) { toast(errorText(error, 'Your availability could not be changed.'), 'error'); } finally { setToggling(false); }
  };

  const cards: [string, string, number | string, string][] = [
    ['fa-inbox', 'Awaiting your response', counts.awaiting, 'assignments'],
    ['fa-play', 'Ready to track', counts.accepted, 'assignments'],
    ['fa-chart-line', 'Stats submitted', Number(metrics.stats_total ?? 0), 'finance'],
    ['fa-calendar-day', 'Submitted today', Number(metrics.stats_today ?? 0), 'finance'],
    ['fa-hourglass-half', 'Awaiting approval', Number(metrics.pending_validation ?? 0), 'finance'],
    ['fa-coins', 'Token balance', Number(metrics.token_balance ?? 0), 'finance'],
  ];
  const playerTotals = (registrations.data?.players ?? {}) as Record<string, number>;
  const clubTotals = (registrations.data?.clubs ?? {}) as Record<string, number>;

  return (
    <div>
      {editing ? <ProfileEditor onClose={() => setEditing(false)} /> : null}

      <div class="card dc-profile">
        {photo ? <img class="dc-profile__photo" src={photo} alt={`${name} photo`} decoding="async" /> : <div class="dc-profile__photo dc-avatar--initials" aria-hidden="true">{initials(name)}</div>}
        <div class="dc-profile__main">
          <h1 class="dc-profile__name">{name}</h1>
          <div class="dc-profile__meta">
            <span class="badge badge-blue"><i class="fas fa-id-badge" aria-hidden="true"></i> {text(user?.dco_id) || 'ID pending'}</span>
            {user?.tier ? <span class="badge badge-yellow">Tier {user.tier}</span> : null}
            <span class={`badge ${available ? 'badge-green' : 'badge-red'}`}>{available ? 'Available' : 'Unavailable'}</span>
          </div>
          <dl class="kv-grid dc-profile__facts">
            <dt class="kv-k">Email</dt><dd class="kv-v">{text(user?.email) || '—'}</dd>
            <dt class="kv-k">Phone</dt><dd class="kv-v">{text(user?.phone) || '—'}</dd>
            <dt class="kv-k">Coverage</dt><dd class="kv-v">{[text(user?.lga), text(user?.state), text(user?.country)].filter(Boolean).join(', ') || '—'}</dd>
          </dl>
          {text(user?.bio) ? <p class="dc-profile__bio">{text(user?.bio)}</p> : null}
        </div>
        <div class="dc-profile__actions">
          <button type="button" class="btn btn-outline btn-sm" onClick={() => setEditing(true)}><i class="fas fa-user-pen" aria-hidden="true"></i> Edit profile</button>
          <button type="button" class={`btn btn-sm ${available ? 'btn-warn-outline' : 'btn-primary'}`} disabled={toggling} aria-pressed={available} onClick={() => { void toggleAvailability(); }}>
            <i class={`fas ${toggling ? 'fa-spinner fa-spin' : available ? 'fa-circle-pause' : 'fa-circle-check'}`} aria-hidden="true"></i> {available ? 'Set unavailable' : 'Set available'}
          </button>
        </div>
      </div>

      <div class="metrics-grid dc-metrics">
        {cards.map(([icon, label, value, tab]) => (
          <button type="button" key={label} class="metric-card dc-metric" onClick={() => goTab(tab as 'assignments' | 'finance')}>
            <i class={`fas ${icon} dc-metric__icon`} aria-hidden="true"></i>
            <div class="metric-val">{failed.includes('metrics') && tab === 'finance' ? '—' : value}</div>
            <div class="metric-lbl">{label}</div>
          </button>
        ))}
      </div>

      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-calendar-check" aria-hidden="true"></i> Next Assignments</span>
          <button type="button" class="btn btn-sm btn-outline" onClick={() => goTab('assignments')}>View all</button>
        </div>
        {failed.includes('assignments') && !data.assignments.length
          ? <EmptyState tone="error" title="Assignments could not be loaded" onRetry={() => { void reload(['assignments']); }} />
          : upcoming.length === 0
            ? <EmptyState icon="fa-clipboard-check" title="No open assignments" hint="New assignments from the admin appear here and in your notifications." />
            : upcoming.map((a) => (
              <div key={a.id} class="dc-row">
                <span class={`dc-kind dc-kind--${a.kind}`}><i class={`fas ${a.kind === 'club' ? 'fa-shield-halved' : 'fa-person-running'}`} aria-hidden="true"></i></span>
                <div class="dc-row__main">
                  <div class="dc-row__title">{assignmentTitle(a)}</div>
                  <div class="dc-muted">{a.kind === 'player' ? `${fixtureLabel(a)} · ` : ''}{formatDate(a.matchDate) || 'Date not set'}{a.matchTime ? ` · ${formatTime(a.matchTime)}` : ''}{a.venue ? ` · ${a.venue}` : ''}</div>
                </div>
                <span class={`badge ${STATUS_TONE[a.status]}`}>{STATUS_LABEL[a.status]}</span>
                {a.status === 'assigned'
                  ? <button type="button" class="btn btn-sm btn-primary" onClick={() => goTab('assignments')}>Respond</button>
                  : <button type="button" class="btn btn-sm btn-outline" onClick={() => (a.kind === 'club' ? openTracker('club', [a.id]) : goTab('assignments'))}>{a.kind === 'club' ? 'Open tracker' : 'Select'}</button>}
              </div>
            ))}
      </div>

      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-user-plus" aria-hidden="true"></i> Your Registrations</span>
          <button type="button" class="btn btn-sm btn-outline" onClick={() => goTab('registration')}>Register</button>
        </div>
        {registrations.error ? <EmptyState tone="error" compact title="Registration totals could not be loaded" onRetry={registrations.reload} />
          : !registrations.data ? <div class="skeleton-wrap"><div class="skeleton" style="height:70px;"></div></div>
          : (
            <div class="table-scroll">
              <table class="dc-table">
                <caption class="sr-only">Players and clubs you registered, by level</caption>
                <thead><tr><th scope="col">Level</th><th scope="col">Players</th><th scope="col">Clubs</th></tr></thead>
                <tbody>
                  {LEVELS.map((level) => <tr key={level}><th scope="row">{level}</th><td>{playerTotals[level] ?? 0}</td><td>{clubTotals[level] ?? 0}</td></tr>)}
                  <tr class="dc-total"><th scope="row">Total</th><td>{LEVELS.reduce((sum, level) => sum + (playerTotals[level] ?? 0), 0)}</td><td>{Number(registrations.data.totalClubs ?? 0)}</td></tr>
                </tbody>
              </table>
            </div>
          )}
      </div>
    </div>
  );
}
