/** Account — the agent's profile (verified fields are read-only), contact details and password. */
import { useEffect, useState } from 'preact/hooks';
import { agentApi, authApi } from '../api';
import SubTabs from '../components/SubTabs';
import { Avatar, BusyButton, Field, KV, Loadable, SectionHead, Tag } from '../components/ui';
import { errorText, formatDate, text, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import DangerZone from './account/DangerZone';
import { useLoad } from '../state/useLoad';
import type { AgentProfile } from '../types';

type View = 'profile' | 'security';
const list = (value: unknown): string => (Array.isArray(value) ? value.map(text).filter(Boolean).join(', ') : text(value));
const url = (value: string): string => (!value || /^https?:\/\//i.test(value) ? value : `https://${value}`);

function ProfileForm({ profile, onSaved }: { profile: AgentProfile; onSaved: () => void }) {
  const { uid, toast } = useDash();
  const initial = { phone: text(profile.phone), whatsapp: text(profile.whatsapp), website: text(profile.website), instagram: text(profile.instagram), linkedin: text(profile.linkedin), bio: text(profile.bio) };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm(initial); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [profile]);
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const phoneError = form.phone && !/^\+?[0-9 ()-]{7,20}$/.test(form.phone) ? 'Enter a valid phone number.' : '';
  const dirty = (Object.keys(form) as (keyof typeof form)[]).some((key) => form[key] !== initial[key]);

  const save = async (event: Event) => {
    event.preventDefault();
    if (!dirty || phoneError || busy) return;
    setBusy(true);
    try {
      await agentApi.saveSettings(uid, form);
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
        <Field label="Website" value={form.website} onInput={set('website')} placeholder="example.com" maxLength={200} />
        <Field label="Instagram" value={form.instagram} onInput={set('instagram')} placeholder="@handle" maxLength={100} />
        <Field label="LinkedIn" value={form.linkedin} onInput={set('linkedin')} placeholder="Profile link" maxLength={200} />
      </div>
      <Field label="About you" value={form.bio} onInput={set('bio')} rows={5} maxLength={1500} hint={`${form.bio.length}/1500 — shown to players who receive your proposals.`} />
      <div class="btn-row" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" disabled={!dirty || busy} onClick={() => setForm(initial)}>Discard</button>
        <BusyButton type="submit" busy={busy} disabled={!dirty || !!phoneError} busyLabel="Saving…">Save changes</BusyButton>
      </div>
    </form>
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
    try {
      await authApi.changePassword(form.current, form.next);
      setForm({ current: '', next: '', repeat: '' });
      toast('Password changed.', 'success');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form class="ag-narrow" onSubmit={submit} noValidate>
      <Field label="Current password" type="password" value={form.current} onInput={set('current')} required autoComplete="current-password" />
      <Field label="New password" type="password" value={form.next} onInput={set('next')} required autoComplete="new-password" error={weak || undefined} />
      <Field label="Repeat new password" type="password" value={form.repeat} onInput={set('repeat')} required autoComplete="new-password" error={mismatch || undefined} />
      {error ? <p class="ag-reason" role="alert">{error}</p> : null}
      <BusyButton type="submit" busy={busy} disabled={!valid} busyLabel="Changing…"><i class="fas fa-key" aria-hidden="true"></i> Change password</BusyButton>
    </form>
  );
}

export default function AccountTab({ active }: { active: boolean }) {
  const { uid, version, refresh, reloadUser, logout } = useDash();
  const [view, setView] = useState<View>('profile');
  const profile = useLoad((signal) => agentApi.profile(uid, signal), [uid, version], active);

  return (
    <>
      <SubTabs<View> label="Account sections" active={view} onChange={setView} items={[
        { id: 'profile', label: 'Profile', icon: 'fa-id-card' }, { id: 'security', label: 'Security', icon: 'fa-lock' },
      ]} />
      {view === 'profile' ? (
        <Loadable state={profile} label="Your profile">
          {({ agent }) => (
            <div class="ag-columns">
              <div class="card">
                <div class="ag-detail-head">
                  <Avatar name={agent.name || 'Agent'} photo={agent.photoUrl} size={84} />
                  <div>
                    <h4>{agent.name || 'Agent'}</h4>
                    <div class="ag-chips">
                      <Tag tone={agent.isVerified ? 'green' : 'amber'} icon={agent.isVerified ? 'fa-circle-check' : 'fa-hourglass-half'}>{agent.isVerified ? 'Verified' : 'Verification pending'}</Tag>
                      <Tag tone="blue">{titleCase(agent.accountType)}</Tag>
                    </div>
                    <div class="ag-muted ag-mono">{agent.agentUid}</div>
                  </div>
                </div>
                <p class="info-note" style="margin-bottom:.75rem;"><i class="fas fa-lock" aria-hidden="true"></i> These details were verified at registration. Contact support to change them.</p>
                <KV rows={[
                  ['Email', agent.email], ['Nationality', text(agent.nationality)], ['Gender', titleCase(agent.gender)],
                  ['Licence number', text(agent.licenseNumber)], ['Experience', agent.yearsExperience ? `${agent.yearsExperience} year${Number(agent.yearsExperience) === 1 ? '' : 's'}` : ''],
                  ['Qualifications', list(agent.professionalQualifications)], ['Languages', list(agent.languages)],
                  ['Operating countries', list(agent.operatingCountries)], ['Players represented', text(agent.totalPlayersRepresented)],
                  ['Plan', titleCase(agent.subscriptionStatus)], ['Trial ends', formatDate(agent.trialEndDate)],
                  ['Website', agent.website ? <a href={url(agent.website)} target="_blank" rel="noopener noreferrer">{agent.website}</a> : ''],
                ]} />
              </div>
              <div class="card">
                <SectionHead title="Contact details" icon="fa-pen" note="You can update these at any time." />
                <ProfileForm profile={agent} onSaved={() => { refresh(); void reloadUser().catch(() => undefined); }} />
              </div>
            </div>
          )}
        </Loadable>
      ) : (
        <>
          <div class="card">
            <SectionHead title="Password" icon="fa-lock" note="Choose a password you do not use anywhere else." />
            <PasswordForm />
            <hr style="border:0;border-top:1px solid var(--border);margin:1.25rem 0;" />
            <button type="button" class="btn btn-outline" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out of this device</button>
          </div>
          <DangerZone active={active} accountName="your agent account" />
        </>
      )}
    </>
  );
}
