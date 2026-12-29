/** Account — profile, bank account, password and subscription. */
import { useEffect, useState } from 'preact/hooks';
import { accountApi, authApi, financeApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Avatar, Metric, SectionHead, Stale, Tag } from '../components/Shared';
import SubTabs from '../components/SubTabs';
import { errorText, first, formatDate, naira, place, text, titleCase } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useSupervisor } from '../state/useSupervisor';
import DangerZone from './account/DangerZone';

type View = 'profile' | 'bank' | 'security' | 'subscription';
const value = (event: Event) => (event.target as HTMLInputElement).value;

function Profile({ active }: { active: boolean }) {
  const { uid, toast, reloadUser } = useSupervisor();
  const profile = useLoad((signal) => accountApi.profile(uid, signal), [uid], active);
  const [form, setForm] = useState<{ full_name: string; phone: string; languages: string } | null>(null);
  const [busy, setBusy] = useState('');
  const data = profile.data;
  useEffect(() => {
    if (!data) return;
    const languages = Array.isArray(data.languages) ? data.languages.join(', ') : text(data.languages);
    setForm({ full_name: first(data.full_name, data.name), phone: text(data.phone), languages });
  }, [data]);

  if (!data || !form) {
    if (profile.error) return <div class="card"><EmptyState tone="error" title="Your profile could not be loaded" hint={profile.error} onRetry={profile.reload} /></div>;
    return <EnejiLoader label="Loading your profile…" />;
  }
  const save = async (event: Event) => {
    event.preventDefault();
    setBusy('save');
    try {
      await accountApi.saveProfile(uid, form);
      await reloadUser();
      profile.reload();
      toast('Profile saved', 'success');
    } catch (error) { toast(errorText(error), 'error'); } finally { setBusy(''); }
  };
  const upload = async (event: Event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setBusy('photo');
    try {
      await accountApi.photo(uid, file);
      await reloadUser();
      profile.reload();
      toast('Photo updated', 'success');
    } catch (error) { toast(errorText(error), 'error', 7000); } finally { setBusy(''); input.value = ''; }
  };
  const facts: [string, string][] = [
    ['Supervisor ID', first(data.supervisor_id, uid)],
    ['Email', text(data.email)],
    ['Tier', text(data.tier) || '1'],
    ['Location', place(data.city, data.lga, data.state, data.country)],
    ['Date of birth', data.date_of_birth || data.dob ? formatDate(data.date_of_birth || data.dob) : ''],
    ['Gender', titleCase(data.gender)],
    ['Member since', data.created_at ? formatDate(data.created_at) : ''],
  ];

  return (
    <>
      <div class="metrics-grid sv-metrics">
        <Metric icon="fa-users" label="Officers on your team" value={data.dcosCount ?? 0} />
        <Metric icon="fa-check-double" label="Submissions approved" value={data.totalApprovals ?? 0} />
        <Metric icon="fa-futbol" label="Matches supervised" value={data.totalMatchesSupervised ?? 0} />
      </div>
      <div class="sv-columns">
        <div class="card">
          <SectionHead icon="fa-id-card" title="Your details" />
          <div class="sv-profile-photo">
            <Avatar name={form.full_name} photo={first(data.photo, data.profileImage)} size={84} />
            <label class={`btn btn-outline btn-sm file-btn ${busy === 'photo' ? 'is-busy' : ''}`}>
              <i class="fas fa-camera" aria-hidden="true"></i> {busy === 'photo' ? 'Uploading…' : 'Change photo'}
              <input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp,image/gif" disabled={!!busy} onChange={upload} />
            </label>
          </div>
          <dl class="kv-grid">
            {facts.filter(([, v]) => v).map(([k, v]) => <><dt class="kv-k">{k}</dt><dd class="kv-v">{v}</dd></>)}
          </dl>
          <div class="sv-chips">
            {data.email_verified || data.is_verified ? <Tag tone="green" icon="fa-circle-check">Verified</Tag> : null}
            {data.is_active === false ? <Tag tone="red">Inactive</Tag> : <Tag tone="green">Active</Tag>}
          </div>
        </div>
        <form class="card" onSubmit={save}>
          <SectionHead icon="fa-pen" title="Edit profile" />
          <div class="form-group"><label for="sv-name">Full name</label><input id="sv-name" required minLength={2} maxLength={120} value={form.full_name} onInput={(e) => setForm({ ...form, full_name: value(e) })} /></div>
          <div class="form-group"><label for="sv-phone">Phone</label><input id="sv-phone" type="tel" maxLength={30} value={form.phone} onInput={(e) => setForm({ ...form, phone: value(e) })} /></div>
          <div class="form-group"><label for="sv-lang">Languages</label><input id="sv-lang" maxLength={200} placeholder="English, French" value={form.languages} onInput={(e) => setForm({ ...form, languages: value(e) })} /></div>
          <button type="submit" class="btn btn-primary" disabled={!!busy}>{busy === 'save' ? 'Saving…' : 'Save changes'}</button>
        </form>
      </div>
    </>
  );
}

function Bank({ active }: { active: boolean }) {
  const { uid, toast } = useSupervisor();
  const account = useLoad((signal) => financeApi.account(uid, signal), [uid], active);
  const [form, setForm] = useState<{ bank_name: string; account_number: string; account_name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (account.data) setForm({ bank_name: text(account.data.bank_name), account_number: text(account.data.account_number), account_name: text(account.data.account_name) });
  }, [account.data]);
  if (!form) {
    if (account.error) return <div class="card"><EmptyState tone="error" title="Your bank account could not be loaded" hint={account.error} onRetry={account.reload} /></div>;
    return <EnejiLoader label="Loading your bank account…" />;
  }
  return (
    <form class="card sv-narrow" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      try { await financeApi.saveAccount(uid, form); account.reload(); toast('Bank account saved', 'success'); }
      catch (error) { toast(errorText(error), 'error'); } finally { setBusy(false); }
    }}>
      <SectionHead icon="fa-building-columns" title="Bank account for payouts" />
      <div class="form-group"><label for="sv-bank">Bank name</label><input id="sv-bank" required minLength={2} maxLength={120} value={form.bank_name} onInput={(e) => setForm({ ...form, bank_name: value(e) })} /></div>
      <div class="form-group"><label for="sv-number">Account number</label><input id="sv-number" required minLength={6} maxLength={34} inputMode="numeric" value={form.account_number} onInput={(e) => setForm({ ...form, account_number: value(e) })} /></div>
      <div class="form-group"><label for="sv-holder">Account name</label><input id="sv-holder" required minLength={2} maxLength={120} value={form.account_name} onInput={(e) => setForm({ ...form, account_name: value(e) })} /></div>
      <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save account'}</button>
    </form>
  );
}

function Security() {
  const { toast, logout } = useSupervisor();
  const [form, setForm] = useState({ current: '', next: '', again: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form class="card sv-narrow" onSubmit={async (event) => {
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
      <SectionHead icon="fa-lock" title="Password" />
      <div class="form-group"><label for="sv-pw-old">Current password</label><input id="sv-pw-old" type="password" autocomplete="current-password" required value={form.current} onInput={(e) => setForm({ ...form, current: value(e) })} /></div>
      <div class="form-group"><label for="sv-pw-new">New password</label><input id="sv-pw-new" type="password" autocomplete="new-password" required minLength={8} value={form.next} onInput={(e) => setForm({ ...form, next: value(e) })} /></div>
      <div class="form-group"><label for="sv-pw-again">Repeat new password</label><input id="sv-pw-again" type="password" autocomplete="new-password" required minLength={8} value={form.again} onInput={(e) => setForm({ ...form, again: value(e) })} /></div>
      {error ? <p class="sv-reason" role="alert">{error}</p> : null}
      <div class="sv-actions">
        <button type="submit" class="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button>
        <button type="button" class="btn btn-outline" onClick={logout}>Sign out</button>
      </div>
    </form>
  );
}

function Subscription({ active }: { active: boolean }) {
  const { uid } = useSupervisor();
  const current = useLoad((signal) => accountApi.subscription(uid, signal), [uid], active);
  const history = useLoad((signal) => accountApi.subscriptionHistory(uid, signal), [uid], active);
  if (!current.data) {
    if (current.error) return <div class="card"><EmptyState tone="error" title="Your subscription could not be loaded" hint={current.error} onRetry={current.reload} /></div>;
    return <EnejiLoader label="Loading subscription…" />;
  }
  const sub = current.data;
  const status = first(sub.subscription_status, sub.status);
  const lines: [string, string][] = [
    ['Plan', titleCase(first(sub.plan_name, sub.plan, sub.package_name))],
    ['Status', titleCase(status)],
    ['Started', sub.start_date || sub.started_at ? formatDate(sub.start_date || sub.started_at) : ''],
    ['Ends', sub.end_date || sub.expires_at ? formatDate(sub.end_date || sub.expires_at) : ''],
    ['Amount', sub.amount ? naira(sub.amount) : ''],
    ['Reference', text(sub.reference)],
  ];
  return (
    <div class="card sv-narrow">
      <SectionHead icon="fa-receipt" title="Subscription" />
      {status === 'NOT_REQUIRED' ? <p class="info-note">Supervisor accounts do not need a subscription.</p>
        : <dl class="kv-grid">{lines.filter(([, v]) => v).map(([k, v]) => <><dt class="kv-k">{k}</dt><dd class="kv-v">{v}</dd></>)}</dl>}
      {history.error ? <Stale error={history.error} onRetry={history.reload} /> : null}
      {history.data && history.data.length ? (
        <>
          <h3 class="sv-sub">History</h3>
          {history.data.map((item, i) => (
            <div class="sv-row" key={i}>
              <div class="sv-row__main"><strong>{titleCase(first(item.plan_name, item.plan, item.package_name)) || 'Subscription'}</strong><span class="sv-muted">{formatDate(item.created_at || item.date)} · {text(item.reference)}</span></div>
              {item.amount ? <span>{naira(item.amount)}</span> : null}
              <Tag>{titleCase(item.status)}</Tag>
            </div>
          ))}
        </>
      ) : null}
    </div>
  );
}

export default function AccountTab({ active }: { active: boolean }) {
  const { requested } = useSupervisor();
  const [view, setView] = useState<View>('profile');
  useEffect(() => {
    if (requested?.tab !== 'account') return;
    if (['profile', 'bank', 'security', 'subscription'].includes(requested.view)) setView(requested.view as View);
  }, [requested?.nonce]);
  return (
    <>
      <SubTabs<View> label="Account" active={view} onChange={setView} items={[
        { id: 'profile', label: 'Profile', icon: 'fa-id-card' },
        { id: 'bank', label: 'Bank account', icon: 'fa-building-columns' },
        { id: 'security', label: 'Security', icon: 'fa-lock' },
        { id: 'subscription', label: 'Subscription', icon: 'fa-receipt' },
      ]} />
      {view === 'profile' ? <Profile active={active} /> : view === 'bank' ? <Bank active={active} /> : view === 'security' ? <><Security /><div class="sv-narrow"><DangerZone active={active} accountName="your supervisor account" /></div></> : <Subscription active={active} />}
    </>
  );
}
