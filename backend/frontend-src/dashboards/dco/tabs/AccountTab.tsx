/** Account — profile, bank account, password and subscription, matching the supervisor's Account tab. */
import { useEffect, useState } from 'preact/hooks';
import { authApi, financeApi, profileApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import SubTabs from '../components/SubTabs';
import { errorText, first, formatDate, initials, naira, text, titleCase, userName, userPhoto } from '../lib/format';
import { useDco } from '../state/useDco';
import DangerZone from './account/DangerZone';
import { useLoad } from '../state/useLoad';

type View = 'profile' | 'bank' | 'security' | 'subscription';
const VIEWS = ['profile', 'bank', 'security', 'subscription'];
const value = (event: Event) => (event.target as HTMLInputElement).value;
const PHOTO_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

function Facts({ rows }: { rows: [string, string][] }) {
  return <dl class="kv-grid">{rows.filter(([, v]) => v).map(([k, v]) => <><dt class="kv-k">{k}</dt><dd class="kv-v">{v}</dd></>)}</dl>;
}

function Profile({ active }: { active: boolean }) {
  const { uid, data, toast, reload } = useDco();
  const user = data.user ?? {};
  const work = useLoad((signal) => financeApi.submissionSummary(uid, signal), [uid], active);
  // Some accounts hold the list as text, e.g. ["English", "Yoruba"].
  const languages = Array.isArray(user.languages) ? user.languages.join(', ') : text(user.languages).replace(/[[\]"]/g, '');
  const saved = { full_name: first(user.full_name, user.name), phone: text(user.phone), languages };
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState('');
  // The Overview tab edits the same record; follow its saved values.
  useEffect(() => { setForm(saved); }, [saved.full_name, saved.phone, saved.languages]);

  const run = async (label: string, job: () => Promise<unknown>, done: string) => {
    setBusy(label);
    try { await job(); await reload(['user']); toast(done, 'success'); }
    catch (error) { toast(errorText(error), 'error', 7000); } finally { setBusy(''); }
  };
  const upload = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const photo = input.files?.[0];
    if (!photo) return;
    if (photo.size > 5 * 1024 * 1024) toast('The photo must be 5 MB or smaller.', 'warning');
    else await run('photo', () => profileApi.update({ photo }), 'Photo updated');
    input.value = '';
  };
  const count = (n: unknown) => (work.data ? Number(n) || 0 : '—');
  const photo = userPhoto(user);

  return (
    <>
      <div class="metrics-grid dc-metrics">
        <div class="metric-card"><div class="metric-val">{count(work.data?.total)}</div><div class="metric-lbl">Submissions</div></div>
        <div class="metric-card"><div class="metric-val">{count(work.data?.approved)}</div><div class="metric-lbl">Submissions approved</div></div>
        <div class="metric-card"><div class="metric-val">{data.assignments.filter((a) => a.status === 'completed').length}</div><div class="metric-lbl">Assignments completed</div></div>
      </div>
      <div class="dc-columns">
        <div class="card">
          <div class="card-title"><i class="fas fa-id-card" aria-hidden="true"></i> Your details</div>
          <div class="dc-profile-photo">
            {photo ? <img class="dc-avatar" src={photo} alt="Your photo" /> : <span class="dc-avatar dc-avatar--initials" aria-hidden="true">{initials(userName(user))}</span>}
            <label class={`btn btn-outline btn-sm file-btn ${busy === 'photo' ? 'is-busy' : ''}`}>
              <i class="fas fa-camera" aria-hidden="true"></i> {busy === 'photo' ? 'Uploading…' : 'Change photo'}
              <input type="file" accept={PHOTO_TYPES} disabled={!!busy} onChange={upload} />
            </label>
          </div>
          <Facts rows={[
            ['DCO ID', first(user.dco_id, uid)], ['Email', text(user.email)], ['Tier', text(user.tier) || '1'],
            ['Location', [user.city, user.lga, user.state, user.country].map(text).filter(Boolean).join(', ')],
            ['Date of birth', user.date_of_birth || user.dob ? formatDate(user.date_of_birth || user.dob) : ''],
            ['Gender', titleCase(user.gender)], ['Member since', user.created_at ? formatDate(user.created_at) : ''],
          ]} />
          <div class="btn-row" style="margin-top:.75rem;">
            {user.email_verified || user.is_verified ? <span class="badge badge-green">Verified</span> : null}
            <span class={`badge ${user.is_active === false ? 'badge-red' : 'badge-green'}`}>{user.is_active === false ? 'Inactive' : 'Active'}</span>
          </div>
        </div>
        <form class="card" onSubmit={(event) => { event.preventDefault(); void run('save', () => profileApi.update(form), 'Profile saved'); }}>
          <div class="card-title"><i class="fas fa-pen" aria-hidden="true"></i> Edit profile</div>
          <div class="form-group"><label for="dc-ac-name">Full name</label><input id="dc-ac-name" required minLength={2} maxLength={120} value={form.full_name} onInput={(e) => setForm({ ...form, full_name: value(e) })} /></div>
          <div class="form-group"><label for="dc-ac-phone">Phone</label><input id="dc-ac-phone" type="tel" maxLength={30} value={form.phone} onInput={(e) => setForm({ ...form, phone: value(e) })} /></div>
          <div class="form-group"><label for="dc-ac-lang">Languages</label><input id="dc-ac-lang" maxLength={200} placeholder="English, French" value={form.languages} onInput={(e) => setForm({ ...form, languages: value(e) })} /></div>
          <button type="submit" class="btn btn-primary" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save changes'}</button>
        </form>
      </div>
    </>
  );
}

function Bank({ active }: { active: boolean }) {
  const { uid, data, toast } = useDco();
  const account = useLoad((signal) => financeApi.withdrawalAccount(uid, signal), [uid], active);
  const [form, setForm] = useState<{ bank_name: string; account_number: string; account_name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (account.data) setForm({ bank_name: text(account.data.bank_name), account_number: text(account.data.account_number), account_name: first(account.data.account_name, data.user?.full_name) });
  }, [account.data]);
  if (!form) {
    if (account.error) return <div class="card"><EmptyState tone="error" title="Your bank account could not be loaded" hint={account.error} onRetry={account.reload} /></div>;
    return <EnejiLoader label="Loading your bank account…" />;
  }
  return (
    <form class="card dc-narrow" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      try { await financeApi.saveWithdrawalAccount(uid, form); account.reload(); toast('Bank account saved', 'success'); }
      catch (error) { toast(errorText(error), 'error'); } finally { setBusy(false); }
    }}>
      <div class="card-title"><i class="fas fa-building-columns" aria-hidden="true"></i> Bank account for payouts</div>
      <div class="form-group"><label for="dc-ac-bank">Bank name</label><input id="dc-ac-bank" required minLength={2} maxLength={120} value={form.bank_name} onInput={(e) => setForm({ ...form, bank_name: value(e) })} /></div>
      <div class="form-group"><label for="dc-ac-number">Account number</label><input id="dc-ac-number" required minLength={6} maxLength={34} inputMode="numeric" value={form.account_number} onInput={(e) => setForm({ ...form, account_number: value(e) })} /></div>
      <div class="form-group"><label for="dc-ac-holder">Account name</label><input id="dc-ac-holder" required minLength={2} maxLength={120} value={form.account_name} onInput={(e) => setForm({ ...form, account_name: value(e) })} /></div>
      <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save account'}</button>
    </form>
  );
}

function Security() {
  const { toast, logout } = useDco();
  const [form, setForm] = useState({ current: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form class="card dc-narrow" onSubmit={async (event) => {
      event.preventDefault();
      setError('');
      if (form.next !== form.again) { setError('The new passwords do not match.'); return; }
      setBusy(true);
      try {
        await authApi.changePassword(form.current, form.next);
        setForm({ current: '', next: '', again: '' });
        toast('Password changed', 'success');
      } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
    }}>
      <div class="card-title"><i class="fas fa-lock" aria-hidden="true"></i> Password</div>
      <div class="form-group"><label for="dc-pw-old">Current password</label><input id="dc-pw-old" type="password" autocomplete="current-password" required value={form.current} onInput={(e) => setForm({ ...form, current: value(e) })} /></div>
      <div class="form-group"><label for="dc-pw-new">New password</label><input id="dc-pw-new" type="password" autocomplete="new-password" required minLength={8} value={form.next} onInput={(e) => setForm({ ...form, next: value(e) })} /></div>
      <div class="form-group"><label for="dc-pw-again">Repeat new password</label><input id="dc-pw-again" type="password" autocomplete="new-password" required minLength={8} value={form.again} onInput={(e) => setForm({ ...form, again: value(e) })} /></div>
      {error ? <p class="dc-error" role="alert">{error}</p> : null}
      <div class="btn-row">
        <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        <button type="button" class="btn btn-outline" onClick={logout}>Sign out</button>
      </div>
    </form>
  );
}

function Subscription({ active }: { active: boolean }) {
  const { uid } = useDco();
  const current = useLoad((signal) => profileApi.subscription(uid, signal), [uid], active);
  const history = useLoad((signal) => profileApi.subscriptionHistory(uid, signal), [uid], active);
  if (!current.data) {
    if (current.error) return <div class="card"><EmptyState tone="error" title="Your subscription could not be loaded" hint={current.error} onRetry={current.reload} /></div>;
    return <EnejiLoader label="Loading subscription…" />;
  }
  const sub = current.data;
  const status = first(sub.subscription_status, sub.status);
  return (
    <div class="card dc-narrow">
      <div class="card-title"><i class="fas fa-receipt" aria-hidden="true"></i> Subscription</div>
      {status === 'NOT_REQUIRED' ? <p class="info-note">DCO accounts do not need a subscription.</p> : <Facts rows={[
        ['Plan', titleCase(first(sub.plan_name, sub.plan, sub.package_name))], ['Status', titleCase(status)],
        ['Started', sub.start_date || sub.started_at ? formatDate(sub.start_date || sub.started_at) : ''],
        ['Ends', sub.end_date || sub.expires_at ? formatDate(sub.end_date || sub.expires_at) : ''],
        ['Amount', sub.amount ? naira(sub.amount) : ''], ['Reference', text(sub.reference)],
      ]} />}
      {history.error ? <EmptyState compact tone="error" title="The history could not be loaded" onRetry={history.reload} /> : null}
      {history.data?.map((item, i) => (
        <div class="dc-history-row" key={i}>
          <span><strong>{titleCase(first(item.plan_name, item.plan, item.package_name)) || 'Subscription'}</strong><small>{formatDate(item.created_at || item.date)} · {text(item.reference)}</small></span>
          {item.amount ? <span>{naira(item.amount)}</span> : null}
          <span class="badge badge-gray">{titleCase(item.status)}</span>
        </div>
      ))}
    </div>
  );
}

export default function AccountTab({ active }: { active: boolean }) {
  const { requestedSubTab } = useDco();
  const [view, setView] = useState<View>('profile');
  useEffect(() => { if (active && requestedSubTab && VIEWS.includes(requestedSubTab)) setView(requestedSubTab as View); }, [active, requestedSubTab]);
  return (
    <>
      <SubTabs<View> label="Account" active={view} onChange={setView} items={[
        { id: 'profile', label: 'Profile', icon: 'fa-id-card' },
        { id: 'bank', label: 'Bank account', icon: 'fa-building-columns' },
        { id: 'security', label: 'Security', icon: 'fa-lock' },
        { id: 'subscription', label: 'Subscription', icon: 'fa-receipt' },
      ]} />
      {view === 'profile' ? <Profile active={active} /> : view === 'bank' ? <Bank active={active} /> : view === 'security' ? <><Security /><div class="dc-narrow"><DangerZone active={active} accountName="your data collection officer account" /></div></> : <Subscription active={active} />}
    </>
  );
}
