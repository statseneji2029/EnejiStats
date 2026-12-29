/** Account — the agent's name, phone and password. */
import { useEffect, useState } from 'preact/hooks';
import { authApi, careApi } from '../api';
import { BusyButton, Field, KV, SectionHead } from '../components/ui';
import { errorText, text, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useDesk } from '../state/useDesk';

export default function AccountTab() {
  const { uid, user, toast, logout } = useDash();
  const { profile, reload } = useDesk();
  const [name, setName] = useState(text(profile?.name));
  const [phone, setPhone] = useState(text(profile?.phone));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(text(profile?.name)); setPhone(text(profile?.phone)); }, [profile?.name, profile?.phone]);
  const phoneError = phone && !/^\+?[0-9 ()-]{7,20}$/.test(phone) ? 'Enter a valid phone number.' : '';
  const dirty = !!profile && (name.trim() !== text(profile.name) || phone.trim() !== text(profile.phone));

  const [form, setForm] = useState({ current: '', next: '', repeat: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const set = (key: keyof typeof form) => (value: string) => setForm((c) => ({ ...c, [key]: value }));
  const weak = form.next && (form.next.length < 8 || !/[A-Za-z]/.test(form.next) || !/\d/.test(form.next)) ? 'Use at least 8 characters with a letter and a number.' : '';
  const mismatch = form.repeat && form.repeat !== form.next ? 'The two passwords do not match.' : '';
  const pwValid = !!form.current && !!form.next && !!form.repeat && !weak && !mismatch;

  const saveProfile = async (event: Event) => {
    event.preventDefault();
    if (!dirty || phoneError || name.trim().length < 2 || saving) return;
    setSaving(true);
    try { await careApi.saveProfile({ name: name.trim(), phone: phone.trim() }); toast('Profile updated.', 'success'); reload(); }
    catch (failure) { toast(errorText(failure), 'error'); }
    finally { setSaving(false); }
  };
  const changePassword = async (event: Event) => {
    event.preventDefault();
    if (!pwValid || pwBusy) return;
    setPwBusy(true);
    setPwError('');
    try { await authApi.changePassword(form.current, form.next); setForm({ current: '', next: '', repeat: '' }); toast('Password changed.', 'success'); }
    catch (failure) { setPwError(errorText(failure)); }
    finally { setPwBusy(false); }
  };

  return (
    <div class="cc-columns">
      <form class="card" onSubmit={saveProfile} noValidate>
        <SectionHead title="Profile" icon="fa-id-card" />
        <KV rows={[['Agent ID', <span class="cc-mono">{uid}</span>], ['Email', text(user.email)], ['Availability', titleCase(profile?.status)]]} />
        <Field label="Display name" value={name} onInput={setName} required maxLength={120} hint="Customers see this name on your replies." error={name.trim().length < 2 ? 'Enter your name.' : undefined} autoComplete="name" />
        <Field label="Phone" type="tel" value={phone} onInput={setPhone} error={phoneError || undefined} autoComplete="tel" />
        <div class="btn-row" style="justify-content:flex-end;"><BusyButton type="submit" busy={saving} disabled={!dirty || !!phoneError || name.trim().length < 2} busyLabel="Saving…">Save profile</BusyButton></div>
      </form>
      <div class="card">
        <SectionHead title="Password" icon="fa-lock" note="Choose a password you do not use anywhere else." />
        <form onSubmit={changePassword} noValidate>
          <Field label="Current password" type="password" value={form.current} onInput={set('current')} required autoComplete="current-password" />
          <Field label="New password" type="password" value={form.next} onInput={set('next')} required autoComplete="new-password" error={weak || undefined} />
          <Field label="Repeat new password" type="password" value={form.repeat} onInput={set('repeat')} required autoComplete="new-password" error={mismatch || undefined} />
          {pwError ? <p class="cc-reason" role="alert">{pwError}</p> : null}
          <BusyButton type="submit" busy={pwBusy} disabled={!pwValid} busyLabel="Changing…"><i class="fas fa-key" aria-hidden="true"></i> Change password</BusyButton>
        </form>
        <hr style="border:0;border-top:1px solid var(--border);margin:1.25rem 0;" />
        <button type="button" class="btn btn-outline" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out of this device</button>
      </div>
    </div>
  );
}
