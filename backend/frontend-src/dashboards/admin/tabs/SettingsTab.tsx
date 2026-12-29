/**
 * Settings — pricing, staff pay, country multipliers, payment gateways and the
 * bank account, each in its own section with one save bar.
 *
 * Only the fields that changed are sent. Pricing changes ask for the
 * administrator's password first (the server requires a fresh confirmation
 * for every pricing write).
 */
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { ApiError, messageOf, settingsApi } from '../api';
import ModalDrawer from '../components/ModalDrawer';
import SubTabs from '../components/SubTabs';
import { Busy, Live, Section } from '../components/ui';
import { human } from '../lib/format';
import { useAdmin, useLoad } from '../state/useAdmin';
import type { Dict } from '../types';
import BankDetails from './settings/BankDetails';
import { CompetitionsCatalogue, LevelsCatalogue } from './settings/Catalogue';
import CountryPricing from './settings/CountryPricing';
import Gateways from './settings/Gateways';
import { PayRates, SubscriptionPricing, TokenCosts, TokenPackages } from './settings/Pricing';
import { clone, same, setIn } from './settings/shared';
import { problemsFor } from './settings/validate';

type SectionId = 'subscriptions' | 'packages' | 'costs' | 'rates' | 'countries' | 'gateways' | 'bank' | 'competitions' | 'levels';
/** Sections that load and save on their own (no shared save bar). */
const STANDALONE: SectionId[] = ['bank', 'competitions', 'levels'];
const SECTIONS: { id: SectionId; label: string; icon: string; title: string; note: string; fields: string[] }[] = [
  { id: 'subscriptions', label: 'Subscriptions', icon: 'fa-crown', title: 'Subscription prices', note: 'Monthly, quarterly and annual prices for every role and level.', fields: ['subscription_pricing'] },
  { id: 'packages', label: 'Token packages', icon: 'fa-coins', title: 'Token packages', note: 'The bundles each role can buy.', fields: ['token_packages'] },
  { id: 'costs', label: 'Token costs', icon: 'fa-tags', title: 'Token costs', note: 'How many tokens each action uses.', fields: ['token_costs', 'registration_costs', 'bio_update_costs'] },
  { id: 'rates', label: 'Staff pay', icon: 'fa-money-bill-wave', title: 'Staff pay rates', note: 'DCO and supervisor earnings, and the platform fee.', fields: ['dco_rates', 'supervisor_rates', 'platform_fee_percent'] },
  { id: 'countries', label: 'Countries', icon: 'fa-earth-africa', title: 'Country pricing', note: 'Adjust prices by country or region.', fields: ['country_multipliers'] },
  { id: 'gateways', label: 'Gateways', icon: 'fa-credit-card', title: 'Payment gateways', note: 'Flutterwave and OPay checkout.', fields: ['flutterwave', 'opay'] },
  { id: 'bank', label: 'Bank account', icon: 'fa-building-columns', title: 'Bank transfer account', note: 'The account customers pay into.', fields: [] },
  { id: 'competitions', label: 'Competitions', icon: 'fa-trophy', title: 'Competitions', note: 'The competitions that can be selected on matches and stats requests.', fields: [] },
  { id: 'levels', label: 'Levels', icon: 'fa-layer-group', title: 'Player and club levels', note: 'The levels a player or a club can be registered at.', fields: [] },
];
/** Fields the server protects with a password confirmation (admin_dashboard_routes.save_settings). */
const NEEDS_PASSWORD = new Set(['token_packages', 'subscription_pricing', 'token_costs', 'registration_costs', 'bio_update_costs', 'dco_rates', 'supervisor_rates', 'country_multipliers', 'platform_fee_percent']);
const FIELD_LABEL: Dict<string> = { subscription_pricing: 'Subscription prices', token_packages: 'Token packages', token_costs: 'Token costs', registration_costs: 'Registration costs', bio_update_costs: 'Bio update costs', dco_rates: 'DCO pay', supervisor_rates: 'Supervisor pay', platform_fee_percent: 'Platform fee', country_multipliers: 'Country multipliers', flutterwave: 'Flutterwave', opay: 'OPay' };

/** What is sent for a field: read-only flags are removed and an empty secret means "keep the saved one". */
const outgoing = (field: string, value: any): any => {
  if (field !== 'flutterwave' && field !== 'opay') return value;
  const { secret_key_configured: _flag, ...rest } = value ?? {};
  return rest;
};

export default function SettingsTab({ active }: { active: boolean }) {
  const { toast, requestedView } = useAdmin();
  const [section, setSection] = useState<SectionId>('subscriptions');
  const [saved, setSaved] = useState<Dict | null>(null);
  const [draft, setDraft] = useState<Dict | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [askPassword, setAskPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [bankDirty, setBankDirty] = useState(false);
  const { data, loading, error, reload } = useLoad<Dict>((signal) => settingsApi.get(signal), [], active);

  useEffect(() => { if (data) { setSaved(clone(data)); setDraft(clone(data)); setProblems([]); } }, [data]);
  useEffect(() => {
    if (requestedView?.tab === 'settings' && SECTIONS.some((item) => item.id === requestedView.view)) setSection(requestedView.view as SectionId);
  }, [requestedView]);

  const change = useCallback((path: (string | number)[], value: unknown) => { setDraft((current) => (current ? setIn(current, path, value) : current)); setProblems([]); }, []);
  const changed = useMemo(() => (saved && draft ? Object.keys(FIELD_LABEL).filter((field) => !same(saved[field], draft[field])) : []), [saved, draft]);
  const dirtySections = useMemo(() => SECTIONS.filter((item) => (item.id === 'bank' ? bankDirty : item.fields.some((field) => changed.includes(field)))).map((item) => item.id), [changed, bankDirty]);

  // Leaving the page with unsaved prices asks first.
  useEffect(() => {
    if (!changed.length && !bankDirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed.length, bankDirty]);

  const discard = () => { if (saved) setDraft(clone(saved)); setProblems([]); };
  const needsPassword = changed.some((field) => NEEDS_PASSWORD.has(field));

  const startSave = () => {
    if (!draft) return;
    const found = changed.flatMap((field) => problemsFor(field, draft[field]));
    setProblems(found);
    if (found.length) { toast(`Fix ${found.length} ${found.length === 1 ? 'problem' : 'problems'} before saving.`, 'warning'); return; }
    if (needsPassword) { setPassword(''); setAskPassword(true); } else void save('');
  };

  const save = async (confirmPassword: string) => {
    if (!draft) return;
    setSaving(true);
    try {
      const token = needsPassword ? (await settingsApi.reauth(confirmPassword)).reauth_token : undefined;
      await settingsApi.save(Object.fromEntries(changed.map((field) => [field, outgoing(field, draft[field])])), token);
      toast(`Saved: ${changed.map((field) => FIELD_LABEL[field]).join(', ')}. New prices apply immediately.`, 'success', 6000);
      setAskPassword(false); setPassword('');
      reload();
    } catch (failure) {
      const wrongPassword = failure instanceof ApiError && failure.status === 401;
      toast(wrongPassword ? messageOf(failure, 'The password is incorrect.') : `Settings were not saved: ${messageOf(failure)}`, 'error', 9000);
      if (!wrongPassword) setAskPassword(false);
    } finally { setSaving(false); }
  };

  const current = SECTIONS.find((item) => item.id === section) ?? SECTIONS[0];
  return (
    <div class="stack">
      <SubTabs label="Settings sections" className="sub-tabs--wide" active={section} onChange={setSection}
        items={SECTIONS.map((item) => ({ id: item.id, label: <>{item.label}{dirtySections.includes(item.id) ? <span class="dirty-dot" title="Unsaved changes" aria-label="unsaved changes"></span> : null}</>, icon: item.icon }))} />

      <Section title={current.title} icon={current.icon} note={current.note}>
        {STANDALONE.includes(section) ? (
          section === 'bank' ? <BankDetails active={active && section === 'bank'} onDirty={setBankDirty} />
            : section === 'competitions' ? <CompetitionsCatalogue active={active && section === 'competitions'} />
              : <LevelsCatalogue active={active && section === 'levels'} />
        ) : (
          <Live loading={loading} error={error} onRetry={reload} label="Loading settings…" hasData={!!draft}>
            {draft ? (
              <div class="settings-body">
                {section === 'subscriptions' ? <SubscriptionPricing draft={draft} change={change} /> : null}
                {section === 'packages' ? <TokenPackages draft={draft} change={change} /> : null}
                {section === 'costs' ? <TokenCosts draft={draft} change={change} /> : null}
                {section === 'rates' ? <PayRates draft={draft} change={change} /> : null}
                {section === 'countries' ? <CountryPricing draft={draft} change={change} active={active && section === 'countries'} /> : null}
                {section === 'gateways' ? <Gateways draft={draft} change={change} /> : null}
              </div>
            ) : null}
          </Live>
        )}
      </Section>

      {problems.length ? (
        <div class="info-note info-note--bad" role="alert">
          <strong>{problems.length} {problems.length === 1 ? 'problem needs' : 'problems need'} fixing:</strong>
          <ul class="problem-list">{problems.slice(0, 8).map((item) => <li key={item}>{item}</li>)}{problems.length > 8 ? <li>…and {problems.length - 8} more</li> : null}</ul>
        </div>
      ) : null}

      {changed.length ? (
        <div class="save-bar" role="region" aria-label="Unsaved changes">
          <span class="save-bar__text"><i class="fas fa-circle-exclamation" aria-hidden="true"></i> Unsaved changes: <strong>{changed.map((field) => FIELD_LABEL[field] || human(field)).join(', ')}</strong></span>
          <span class="btn-row">
            <button type="button" class="btn btn-white btn-sm" onClick={discard} disabled={saving}>Discard</button>
            <button type="button" class="btn btn-gold btn-sm" onClick={startSave} disabled={saving}><Busy busy={saving && !askPassword} idle={<><i class="fas fa-floppy-disk" aria-hidden="true"></i> Save changes</>}>Saving…</Busy></button>
          </span>
        </div>
      ) : null}

      {askPassword ? (
        <ModalDrawer title={<><i class="fas fa-lock" aria-hidden="true"></i> Confirm your password</>} onClose={() => { if (!saving) setAskPassword(false); }} width={440} dismissOnBackdrop={false}>
          <form onSubmit={(event) => { event.preventDefault(); if (password) void save(password); }}>
            <p class="confirm-dialog__message">Changing prices needs your administrator password. You are saving: <strong>{changed.map((field) => FIELD_LABEL[field]).join(', ')}</strong>.</p>
            <div class="form-group">
              <label for="st-confirm-password">Administrator password</label>
              <input id="st-confirm-password" type="password" value={password} autoComplete="current-password" data-autofocus required onInput={(event) => setPassword(event.currentTarget.value)} />
            </div>
            <div class="btn-row btn-row--end">
              <button type="button" class="btn btn-outline" onClick={() => setAskPassword(false)} disabled={saving}>Cancel</button>
              <button type="submit" class="btn btn-primary" disabled={saving || !password}><Busy busy={saving} idle="Confirm and save">Saving…</Busy></button>
            </div>
          </form>
        </ModalDrawer>
      ) : null}
    </div>
  );
}
