/** Payment gateways — Flutterwave and OPay keys. Secret keys are write-only: they are never sent back to the browser. */
import type { Dict } from '../../types';
import { Group, type EditorProps } from './shared';

function TextRow({ id, label, value, onChange, secret, placeholder, hint }: { id: string; label: string; value: string; onChange: (value: string) => void; secret?: boolean; placeholder?: string; hint?: string }) {
  return (
    <div class="form-group">
      <label for={id}>{label}</label>
      <input id={id} type={secret ? 'password' : 'text'} value={value} placeholder={placeholder} autoComplete={secret ? 'new-password' : 'off'} spellcheck={false} onInput={(event) => onChange(event.currentTarget.value.trim())} />
      {hint ? <small class="field-hint">{hint}</small> : null}
    </div>
  );
}

export default function Gateways({ draft, change }: EditorProps) {
  const fw = (draft.flutterwave ?? {}) as Dict;
  const opay = (draft.opay ?? {}) as Dict;
  const secretHint = (configured: boolean) => (configured ? 'A secret key is saved. Leave empty to keep it, or type a new one to replace it.' : 'No secret key is saved yet.');
  const fwReady = !!fw.public_key && (!!fw.secret_key || !!fw.secret_key_configured);
  const opayReady = !!opay.enabled && !!opay.merchant_id && !!opay.public_key && (!!opay.secret_key || !!opay.secret_key_configured);
  return (
    <>
      <div class="info-note">Bank transfer is always available to customers. Card and wallet checkout appear only for the gateways that are fully configured here.</div>
      <Group title="Flutterwave" note={<span class={`pill ${fwReady ? 'pill-green' : 'pill-gray'}`}>{fwReady ? 'Available at checkout' : 'Not configured'}</span>}>
        <div class="form-row">
          <TextRow id="gw-fw-public" label="Public key" value={String(fw.public_key ?? '')} onChange={(value) => change(['flutterwave', 'public_key'], value)} placeholder="FLWPUBK-…" />
          <TextRow id="gw-fw-secret" label="Secret key" secret value={String(fw.secret_key ?? '')} onChange={(value) => change(['flutterwave', 'secret_key'], value)} hint={secretHint(!!fw.secret_key_configured)} />
          <TextRow id="gw-fw-hash" label="Webhook hash" value={String(fw.webhook_hash ?? '')} onChange={(value) => change(['flutterwave', 'webhook_hash'], value)} hint="Must match the secret hash set in your Flutterwave dashboard." />
        </div>
      </Group>
      <Group title="OPay" note={<span class={`pill ${opayReady ? 'pill-green' : 'pill-gray'}`}>{opayReady ? 'Available at checkout' : opay.enabled ? 'Enabled but incomplete' : 'Switched off'}</span>}>
        <label class="switch"><input type="checkbox" checked={!!opay.enabled} onChange={(event) => change(['opay', 'enabled'], event.currentTarget.checked)} /><span>Offer OPay at checkout</span></label>
        <div class="form-row">
          <div class="form-group">
            <label for="gw-op-env">Environment</label>
            <select id="gw-op-env" value={String(opay.environment || 'sandbox')} onChange={(event) => change(['opay', 'environment'], event.currentTarget.value)}><option value="sandbox">Sandbox (testing)</option><option value="production">Production (live payments)</option></select>
          </div>
          <TextRow id="gw-op-merchant" label="Merchant ID" value={String(opay.merchant_id ?? '')} onChange={(value) => change(['opay', 'merchant_id'], value)} />
          <TextRow id="gw-op-public" label="Public key" value={String(opay.public_key ?? '')} onChange={(value) => change(['opay', 'public_key'], value)} />
          <TextRow id="gw-op-secret" label="Secret key" secret value={String(opay.secret_key ?? '')} onChange={(value) => change(['opay', 'secret_key'], value)} hint={secretHint(!!opay.secret_key_configured)} />
          <TextRow id="gw-op-method" label="Payment method (optional)" value={String(opay.pay_method ?? '')} onChange={(value) => change(['opay', 'pay_method'], value)} placeholder="e.g. BankCard" />
          <TextRow id="gw-op-webhook" label="Webhook URL (optional)" value={String(opay.webhook_url ?? '')} onChange={(value) => change(['opay', 'webhook_url'], value)} placeholder="https://…/api/payment/opay/callback" />
        </div>
      </Group>
    </>
  );
}
