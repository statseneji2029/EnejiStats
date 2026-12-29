/** Account — the officer's name and phone, email preferences and a password change confirmed by an emailed code. */
import { useEffect, useState } from 'preact/hooks';
import { coApi } from '../api';
import { BusyButton, Field, KV, SectionHead, Toggle } from '../components/ui';
import { errorText, first, text } from '../lib/format';
import { useDash } from '../state/useDash';

const PREFS: [string, string, string][] = [
  ['emailAnnouncements', 'Email me a copy of announcements I send', 'A record of each announcement in your inbox.'],
  ['emailTickets', 'Email me when support tickets are escalated', 'So urgent customer issues reach you quickly.'],
  ['browserNotif', 'Show browser notifications', 'While this dashboard is open.'],
];

export default function AccountTab() {
  const { uid, user, toast, refresh, logout } = useDash();
  const [name, setName] = useState(first(user.name, user.full_name));
  const [phone, setPhone] = useState(text(user.phone));
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(first(user.name, user.full_name)); setPhone(text(user.phone)); }, [user.name, user.full_name, user.phone]);
  const phoneError = phone && !/^\+?[0-9 ()-]{7,20}$/.test(phone) ? 'Enter a valid phone number.' : '';
  const dirty = name.trim() !== first(user.name, user.full_name) || phone.trim() !== text(user.phone);

  const stored = (user.notification_prefs || user.notificationPrefs || {}) as Record<string, boolean>;
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [prefBusy, setPrefBusy] = useState('');
  const prefValue = (key: string) => (key in prefs ? prefs[key] : stored[key] !== false);

  const [step, setStep] = useState<'idle' | 'code'>('idle');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');
  const weak = password && (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) ? 'Use at least 8 characters with a letter and a number.' : '';
  const mismatch = repeat && repeat !== password ? 'The two passwords do not match.' : '';

  const saveProfile = async (event: Event) => {
    event.preventDefault();
    if (!dirty || phoneError || name.trim().length < 2 || saving) return;
    setSaving(true);
    try { await coApi.saveProfile({ name: name.trim(), phone: phone.trim() }); toast('Profile updated.', 'success'); refresh(); }
    catch (failure) { toast(errorText(failure), 'error'); }
    finally { setSaving(false); }
  };
  const changePref = async (key: string, next: boolean) => {
    setPrefs((current) => ({ ...current, [key]: next }));
    setPrefBusy(key);
    try { await coApi.savePrefs({ [key]: next }); }
    catch (failure) { setPrefs((current) => ({ ...current, [key]: !next })); toast(errorText(failure), 'error'); }
    finally { setPrefBusy(''); }
  };
  const requestCode = async () => {
    setPwBusy(true);
    setPwError('');
    try { await coApi.requestOtp(text(user.email)); setStep('code'); toast('A verification code was sent to your email.', 'success'); }
    catch (failure) { setPwError(errorText(failure)); }
    finally { setPwBusy(false); }
  };
  const changePassword = async (event: Event) => {
    event.preventDefault();
    if (pwBusy || weak || mismatch || otp.trim().length < 4 || !password) return;
    setPwBusy(true);
    setPwError('');
    try {
      await coApi.changePassword(otp.trim(), password);
      toast('Password changed.', 'success');
      setStep('idle'); setOtp(''); setPassword(''); setRepeat('');
    } catch (failure) { setPwError(errorText(failure)); }
    finally { setPwBusy(false); }
  };

  return (
    <div class="co-columns">
      <div class="co-stack">
        <form class="card" onSubmit={saveProfile} noValidate>
          <SectionHead title="Profile" icon="fa-id-card" />
          <KV rows={[['Officer ID', <span class="co-mono">{uid}</span>], ['Email', text(user.email)], ['Role', 'Communications Officer']]} />
          <Field label="Display name" value={name} onInput={setName} required maxLength={120} error={name.trim().length < 2 ? 'Enter your name.' : undefined} autoComplete="name" />
          <Field label="Phone" type="tel" value={phone} onInput={setPhone} error={phoneError || undefined} autoComplete="tel" />
          <div class="btn-row" style="justify-content:flex-end;"><BusyButton type="submit" busy={saving} disabled={!dirty || !!phoneError || name.trim().length < 2} busyLabel="Saving…">Save profile</BusyButton></div>
        </form>
        <div class="card">
          <SectionHead title="Preferences" icon="fa-sliders" />
          {PREFS.map(([key, label, hint]) => <Toggle key={key} label={label} hint={hint} checked={prefValue(key)} disabled={prefBusy === key} onChange={(next) => { void changePref(key, next); }} />)}
        </div>
      </div>
      <div class="card">
        <SectionHead title="Password" icon="fa-lock" note="For your security, a code is emailed to you before the password changes." />
        {step === 'idle' ? (
          <>
            <p class="co-muted" style="margin-bottom:.75rem;">The code is sent to <strong>{text(user.email) || 'your email address'}</strong> and is valid for a few minutes.</p>
            {pwError ? <p class="co-reason" role="alert">{pwError}</p> : null}
            <BusyButton busy={pwBusy} onClick={requestCode} disabled={!text(user.email)} busyLabel="Sending code…"><i class="fas fa-envelope" aria-hidden="true"></i> Email me a code</BusyButton>
          </>
        ) : (
          <form onSubmit={changePassword} noValidate>
            <Field label="Verification code" value={otp} onInput={setOtp} required inputMode="numeric" autoComplete="one-time-code" maxLength={8} />
            <Field label="New password" type="password" value={password} onInput={setPassword} required autoComplete="new-password" error={weak || undefined} />
            <Field label="Repeat new password" type="password" value={repeat} onInput={setRepeat} required autoComplete="new-password" error={mismatch || undefined} />
            {pwError ? <p class="co-reason" role="alert">{pwError}</p> : null}
            <div class="btn-row">
              <BusyButton type="submit" busy={pwBusy} disabled={!!weak || !!mismatch || otp.trim().length < 4 || !password || !repeat} busyLabel="Changing…">Change password</BusyButton>
              <button type="button" class="btn btn-ghost" disabled={pwBusy} onClick={requestCode}>Send a new code</button>
              <button type="button" class="btn btn-outline" disabled={pwBusy} onClick={() => { setStep('idle'); setPwError(''); }}>Cancel</button>
            </div>
          </form>
        )}
        <hr style="border:0;border-top:1px solid var(--border);margin:1.25rem 0;" />
        <button type="button" class="btn btn-outline" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out of this device</button>
      </div>
    </div>
  );
}
