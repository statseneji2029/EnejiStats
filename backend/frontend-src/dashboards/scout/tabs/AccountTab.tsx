/** Account — profile (verified identity is read-only), photo, notification preferences and password. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { authApi, scoutApi } from '../api';
import SubTabs from '../components/SubTabs';
import { Avatar, BusyButton, Field, KV, Loadable, SectionHead, Tag, Toggle } from '../components/ui';
import { errorText, first, formatDate, text, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import DangerZone from './account/DangerZone';
import { useLoad } from '../state/useLoad';
import type { Dict } from '../types';

type View = 'profile' | 'settings' | 'security';
const EDITABLE = ['phone', 'whatsapp', 'affiliation_type', 'affiliated_club', 'role_in_org', 'operating_region', 'years_experience', 'specialization', 'linkedin', 'instagram', 'detailed_address', 'bio'] as const;
type EditKey = typeof EDITABLE[number];

function ProfileForm({ profile, onSaved }: { profile: Dict; onSaved: () => void }) {
  const { uid, toast } = useDash();
  const read = () => Object.fromEntries(EDITABLE.map((key) => [key, text(profile[key])])) as Record<EditKey, string>;
  const [form, setForm] = useState(read);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm(read()); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [profile]);
  const initial = read();
  const set = (key: EditKey) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const phoneError = form.phone && !/^\+?[0-9 ()-]{7,20}$/.test(form.phone) ? 'Enter a valid phone number.' : '';
  const changed = EDITABLE.filter((key) => form[key] !== initial[key]);

  const save = async (event: Event) => {
    event.preventDefault();
    if (!changed.length || phoneError || busy) return;
    setBusy(true);
    try {
      await scoutApi.saveProfile(uid, Object.fromEntries(changed.map((key) => [key, form[key].trim()])));
      toast('Profile updated.', 'success');
      onSaved();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate>
      <div class="form-row">
        <Field label="Phone" type="tel" value={form.phone} onInput={set('phone')} error={phoneError || undefined} autoComplete="tel" />
        <Field label="WhatsApp" type="tel" value={form.whatsapp} onInput={set('whatsapp')} />
      </div>
      <div class="form-row">
        <Field label="Affiliation" value={form.affiliation_type} onInput={set('affiliation_type')} maxLength={80} placeholder="Club, agency or independent" />
        <Field label="Organisation" value={form.affiliated_club} onInput={set('affiliated_club')} maxLength={120} />
        <Field label="Role" value={form.role_in_org} onInput={set('role_in_org')} maxLength={80} />
      </div>
      <div class="form-row">
        <Field label="Operating region" value={form.operating_region} onInput={set('operating_region')} maxLength={120} />
        <Field label="Specialisation" value={form.specialization} onInput={set('specialization')} maxLength={120} />
        <Field label="Years of experience" type="number" value={form.years_experience} onInput={set('years_experience')} min={0} max={60} inputMode="numeric" />
      </div>
      <div class="form-row">
        <Field label="LinkedIn" value={form.linkedin} onInput={set('linkedin')} maxLength={200} />
        <Field label="Instagram" value={form.instagram} onInput={set('instagram')} maxLength={100} />
      </div>
      <Field label="Address" value={form.detailed_address} onInput={set('detailed_address')} maxLength={250} />
      <Field label="About you" value={form.bio} onInput={set('bio')} rows={4} maxLength={1500} hint={`${form.bio.length}/1500`} />
      <div class="btn-row" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" disabled={!changed.length || busy} onClick={() => setForm(initial)}>Discard</button>
        <BusyButton type="submit" busy={busy} disabled={!changed.length || !!phoneError} busyLabel="Saving…">Save changes</BusyButton>
      </div>
    </form>
  );
}

const PREFS: [string, string, string][] = [
  ['notify_watchlist', 'Watchlist updates', 'When a followed player has new approved statistics.'],
  ['notify_reports', 'Report activity', 'When a background check or a report request is completed.'],
  ['notify_payments', 'Payments', 'When a payment is confirmed or needs attention.'],
  ['notify_system', 'Announcements', 'Platform news and maintenance notices.'],
];

function SettingsForm({ profile, onSaved }: { profile: Dict; onSaved: () => void }) {
  const { uid, toast } = useDash();
  const stored: Dict = profile.settings || {};
  const [saving, setSaving] = useState('');
  const [local, setLocal] = useState<Dict>({});
  const value = (key: string): boolean => (key in local ? local[key] : key === 'profile_visible' ? profile.profile_visible !== false : stored[key] !== false);
  const change = async (key: string, next: boolean) => {
    setLocal((current) => ({ ...current, [key]: next }));
    setSaving(key);
    try { await scoutApi.saveSettings(uid, { [key]: next }); onSaved(); }
    catch (failure) { setLocal((current) => ({ ...current, [key]: !next })); toast(errorText(failure), 'error'); }
    finally { setSaving(''); }
  };
  return (
    <>
      {PREFS.map(([key, label, hint]) => <Toggle key={key} label={label} hint={hint} checked={value(key)} disabled={saving === key} onChange={(next) => { void change(key, next); }} />)}
      <hr style="border:0;border-top:1px solid var(--border);margin:.75rem 0;" />
      <Toggle label="Show my profile to clubs and agents" hint="When off, your name is hidden from other accounts." checked={value('profile_visible')} disabled={saving === 'profile_visible'} onChange={(next) => { void change('profile_visible', next); }} />
      <p class="sc-muted" role="status">{saving ? 'Saving…' : 'Changes are saved as you make them.'}</p>
    </>
  );
}

function PasswordForm() {
  const { toast } = useDash();
  const [form, setForm] = useState({ current: '', next: '', repeat: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (value: string) => setForm((c) => ({ ...c, [key]: value }));
  const weak = form.next && (form.next.length < 8 || !/[A-Za-z]/.test(form.next) || !/\d/.test(form.next)) ? 'Use at least 8 characters with a letter and a number.' : '';
  const mismatch = form.repeat && form.repeat !== form.next ? 'The two passwords do not match.' : '';
  const valid = !!form.current && !!form.next && !!form.repeat && !weak && !mismatch;
  const submit = async (event: Event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try { await authApi.changePassword(form.current, form.next); setForm({ current: '', next: '', repeat: '' }); toast('Password changed.', 'success'); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  return (
    <form class="sc-narrow" onSubmit={submit} noValidate>
      <Field label="Current password" type="password" value={form.current} onInput={set('current')} required autoComplete="current-password" />
      <Field label="New password" type="password" value={form.next} onInput={set('next')} required autoComplete="new-password" error={weak || undefined} />
      <Field label="Repeat new password" type="password" value={form.repeat} onInput={set('repeat')} required autoComplete="new-password" error={mismatch || undefined} />
      {error ? <p class="sc-reason" role="alert">{error}</p> : null}
      <BusyButton type="submit" busy={busy} disabled={!valid} busyLabel="Changing…"><i class="fas fa-key" aria-hidden="true"></i> Change password</BusyButton>
    </form>
  );
}

export default function AccountTab({ active }: { active: boolean }) {
  const { uid, toast, version, refresh, reloadUser, requested, logout } = useDash();
  const [view, setView] = useState<View>('profile');
  const profile = useLoad((signal) => scoutApi.profile(uid, signal), [uid, version], active);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => { if (requested?.tab === 'account' && ['profile', 'settings', 'security'].includes(requested.view)) setView(requested.view as View); }, [requested]);
  const saved = () => { refresh(); void reloadUser().catch(() => undefined); };

  const upload = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast('Choose a JPG, PNG or WebP image.', 'error'); return; }
    if (file.size > 5 * 1024 * 1024) { toast('The photo must be smaller than 5 MB.', 'error'); return; }
    setUploading(true);
    try { await scoutApi.photo(uid, file); toast('Photo updated.', 'success'); saved(); }
    catch (failure) { toast(errorText(failure), 'error'); }
    finally { setUploading(false); }
  };

  return (
    <>
      <SubTabs<View> label="Account sections" active={view} onChange={setView} items={[
        { id: 'profile', label: 'Profile', icon: 'fa-id-card' }, { id: 'settings', label: 'Preferences', icon: 'fa-sliders' }, { id: 'security', label: 'Security', icon: 'fa-lock' },
      ]} />
      {view === 'security' ? (
        <>
          <div class="card">
            <SectionHead title="Password" icon="fa-lock" note="Choose a password you do not use anywhere else." />
            <PasswordForm />
            <hr style="border:0;border-top:1px solid var(--border);margin:1.25rem 0;" />
            <button type="button" class="btn btn-outline" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out of this device</button>
          </div>
          <DangerZone active={active} accountName="your scout account" />
        </>
      ) : (
        <Loadable state={profile} label="Your profile">
          {({ profile: data }) => (view === 'settings' ? (
            <div class="card sc-narrow"><SectionHead title="Preferences" icon="fa-sliders" /><SettingsForm profile={data} onSaved={refresh} /></div>
          ) : (
            <div class="sc-columns">
              <div class="card">
                <div class="sc-profile-photo">
                  <Avatar name={first(data.full_name, data.name) || 'Scout'} photo={first(data.avatar, data.photo_url, data.photo)} size={84} />
                  <div>
                    <h4 style="font-size:1.1rem;font-weight:900;">{first(data.full_name, data.name) || 'Scout'}</h4>
                    <div class="sc-chips"><Tag tone={data.is_verified ? 'green' : 'amber'} icon={data.is_verified ? 'fa-circle-check' : 'fa-hourglass-half'}>{data.is_verified ? 'Verified' : 'Verification pending'}</Tag></div>
                    <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" aria-label="Choose a profile photo" onChange={upload} />
                    <button type="button" class={`btn btn-outline btn-sm file-btn ${uploading ? 'is-busy' : ''}`} style="margin-top:.4rem;" disabled={uploading} onClick={() => fileInput.current?.click()}>
                      <i class={`fas ${uploading ? 'fa-spinner fa-spin' : 'fa-camera'}`} aria-hidden="true"></i> {uploading ? 'Uploading…' : 'Change photo'}
                    </button>
                  </div>
                </div>
                <p class="info-note" style="margin-bottom:.75rem;"><i class="fas fa-lock" aria-hidden="true"></i> These details were verified at registration. Contact support to change them.</p>
                <KV rows={[
                  ['Scout ID', <span class="sc-mono">{first(data.scout_id, data.user_id, uid)}</span>], ['Email', text(data.email)],
                  ['Date of birth', formatDate(data.dob)], ['Gender', titleCase(data.gender)], ['Nationality', text(data.nationality)],
                  ['Country', text(data.country)], ['State', text(data.state)], ['LGA', text(data.lga)], ['Member since', formatDate(data.created_at)],
                ]} />
              </div>
              <div class="card"><SectionHead title="Professional and contact details" icon="fa-pen" note="You can update these at any time." /><ProfileForm profile={data} onSaved={saved} /></div>
            </div>
          ))}
        </Loadable>
      )}
    </>
  );
}
