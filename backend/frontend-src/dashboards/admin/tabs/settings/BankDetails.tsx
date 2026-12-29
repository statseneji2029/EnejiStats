/** Bank transfer details — the one account customers are told to pay into (shown in every payment window). */
import { useEffect, useState } from 'preact/hooks';
import { settingsApi } from '../../api';
import { Busy, CopyText, Field, KeyValues, Live } from '../../components/ui';
import { pick } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';
import { Group, same } from './shared';

const EMPTY = { account_name: '', account_number: '', bank_name: '', sort_code: '', swift: '', payment_reference: '', instructions: '' };
type Bank = typeof EMPTY;

export default function BankDetails({ active, onDirty }: { active: boolean; onDirty: (dirty: boolean) => void }) {
  const { toast } = useAdmin();
  const { busy, run } = useAction(toast);
  const [form, setForm] = useState<Bank>(EMPTY);
  const [saved, setSaved] = useState<Bank>(EMPTY);
  const { data, loading, error, reload } = useLoad<Bank>(async (signal) => {
    const response = await settingsApi.bank(signal);
    const bank = (response.bank_details || response.bank || {}) as Dict;
    return {
      account_name: String(pick(bank, ['account_name', 'bank_account_name'])), account_number: String(pick(bank, ['account_number', 'bank_account_number'])),
      bank_name: String(pick(bank, ['bank_name'])), sort_code: String(pick(bank, ['sort_code', 'routing_number'])), swift: String(pick(bank, ['swift', 'swift_code'])),
      payment_reference: String(pick(bank, ['payment_reference', 'reference'])), instructions: String(pick(bank, ['instructions', 'payment_instructions'])),
    };
  }, [], active);
  useEffect(() => { if (data) { setForm(data); setSaved(data); } }, [data]);
  const dirty = !same(form, saved);
  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  const set = (key: keyof Bank) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  const save = async (event: Event) => {
    event.preventDefault();
    const body = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()])) as Bank;
    if (!body.account_name || !body.account_number || !body.bank_name) { toast('Account name, account number and bank name are required.', 'warning'); return; }
    if (!/^[-A-Za-z0-9\s]{4,40}$/.test(body.account_number)) { toast('Check the account number: 4–40 letters, digits, spaces or hyphens.', 'warning'); return; }
    if (await run('bank', () => settingsApi.saveBank(body), 'Bank details saved. Customers see them in the payment window straight away.')) { setSaved(body); setForm(body); }
  };

  return (
    <Live loading={loading} error={error} onRetry={reload} label="Loading bank details…" hasData={!!data}>
      <div class="grid-2 grid-2--form">
        <Group title="Receiving account" note="Customers paying by bank transfer are shown exactly these details.">
          <form onSubmit={save}>
            <div class="form-row">
              <Field id="bk-bank" label="Bank name" value={form.bank_name} onChange={set('bank_name')} required maxLength={80} />
              <Field id="bk-name" label="Account name" value={form.account_name} onChange={set('account_name')} required maxLength={120} />
              <Field id="bk-number" label="Account number" value={form.account_number} onChange={set('account_number')} required maxLength={40} inputMode="numeric" />
              <Field id="bk-sort" label="Sort / routing code" value={form.sort_code} onChange={set('sort_code')} maxLength={30} />
              <Field id="bk-swift" label="SWIFT / BIC" value={form.swift} onChange={set('swift')} maxLength={20} />
              <Field id="bk-ref" label="Payment reference note" value={form.payment_reference} onChange={set('payment_reference')} maxLength={120} placeholder="e.g. Use your payment reference as narration" />
            </div>
            <Field id="bk-instructions" label="Instructions for customers" value={form.instructions} onChange={set('instructions')} rows={3} maxLength={600} />
            <div class="btn-row btn-row--end">
              <button type="button" class="btn btn-outline" disabled={!dirty || busy === 'bank'} onClick={() => setForm(saved)}>Discard changes</button>
              <button type="submit" class="btn btn-primary" disabled={!dirty || busy === 'bank'}><Busy busy={busy === 'bank'} idle={<><i class="fas fa-floppy-disk" aria-hidden="true"></i> Save bank details</>}>Saving…</Busy></button>
            </div>
          </form>
        </Group>
        <Group title="What customers see" note="Live preview of the payment window.">
          {form.bank_name || form.account_number ? (
            <div class="bank-preview">
              <div class="bank-preview__bank"><i class="fas fa-building-columns" aria-hidden="true"></i> {form.bank_name || 'Bank name'}</div>
              <div class="bank-preview__number">{form.account_number ? <CopyText value={form.account_number} label="Copy account number" /> : 'Account number'}</div>
              <div class="bank-preview__name">{form.account_name || 'Account name'}</div>
              <KeyValues columns={1} items={[['Sort / routing code', form.sort_code], ['SWIFT / BIC', form.swift], ['Reference', form.payment_reference]]} />
              {form.instructions ? <p class="bank-preview__note">{form.instructions}</p> : null}
            </div>
          ) : <div class="info-note info-note--warn"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> No bank account is saved yet, so customers cannot pay by bank transfer.</div>}
        </Group>
      </div>
    </Live>
  );
}
