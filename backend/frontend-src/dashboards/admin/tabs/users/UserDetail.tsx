/** Account sheet — the full record of one user with every admin action on it. */
import { useState } from 'preact/hooks';
import { usersApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, CopyText, Field, KeyValues, Live, RoleBadge, StatusBadge } from '../../components/ui';
import { fmtCount, fmtDate, fmtDateTime, human, personName, pick, safeUrl } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

const HIDDEN = /password|hash|token|secret|otp|liveness|_id$|^_id$/i;

export default function UserDetail({ uid, onClose, onChanged }: { uid: string; onClose: () => void; onChanged: () => void }) {
  const { toast } = useAdmin();
  const { data: user, loading, error, reload } = useLoad<Dict>((signal) => usersApi.detail(uid, signal), [uid]);
  const { busy, run } = useAction(toast);
  const [panel, setPanel] = useState<'' | 'message' | 'tokens'>('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [kind, setKind] = useState<'credit' | 'debit'>('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState<'' | 'suspend' | 'delete'>('');

  const done = () => { reload(); onChanged(); };
  const name = personName(user, uid);
  const isActive = user?.is_active !== false;
  const walletRole = ['player', 'club', 'scout', 'dco', 'agent'].includes(String(user?.role || ''));

  const sendMessage = async (event: Event) => {
    event.preventDefault();
    if (!message.trim()) return;
    if (await run('message', () => usersApi.message(uid, subject.trim() || 'Message from EnejiStats Admin', message.trim()), 'Message sent to the user’s notifications and email.')) { setMessage(''); setSubject(''); setPanel(''); }
  };
  const adjustTokens = async (event: Event) => {
    event.preventDefault();
    const value = Math.floor(Number(amount));
    if (!value || value <= 0) { toast('Enter a whole number of tokens greater than zero.', 'warning'); return; }
    if (!reason.trim()) { toast('Give a reason; it is recorded in the token ledger.', 'warning'); return; }
    if (await run('tokens', () => usersApi.tokens(uid, kind, value, reason.trim()), `${fmtCount(value)} ${value === 1 ? 'token' : 'tokens'} ${kind === 'credit' ? 'credited' : 'debited'}.`)) { setAmount(''); setReason(''); setPanel(''); done(); }
  };
  const simple = async (action: 'activate' | 'verify') => {
    if (await run(action, () => usersApi.action(uid, action), action === 'verify' ? 'Email marked as verified.' : 'Account reactivated.')) done();
  };
  const confirmed = async (why: string) => {
    if (!confirm) return;
    const ok = await run(confirm, () => usersApi.action(uid, confirm, why), confirm === 'delete' ? 'Account deleted.' : 'Account suspended.');
    if (!ok) return;
    setConfirm('');
    if (confirm === 'delete') { onChanged(); onClose(); } else done();
  };

  const subscription = (user?.subscription || null) as Dict | null;
  const known = new Set(['full_name', 'name', 'first_name', 'last_name', 'firstName', 'lastName', 'email', 'phone', 'role', 'type', 'uid', 'user_id', 'unique_id', 'is_active', 'is_verified', 'email_verified', 'created_at', 'updated_at', 'token_balance', 'token_expiry', 'subscription', 'country', 'state', 'lga', 'city', 'approval_status', 'photo_url', 'profile_photo']);
  const extra = Object.entries(user ?? {}).filter(([key, value]) => !known.has(key) && !HIDDEN.test(key) && value !== null && value !== '' && typeof value !== 'object').slice(0, 24);

  return (
    <ModalDrawer title={<><i class="fas fa-id-card" aria-hidden="true"></i> Account details</>} onClose={onClose} width={760}>
      <Live loading={loading} error={error} onRetry={reload} label="Loading account…" hasData={!!user}>
        {user ? (
          <div class="stack">
            <div class="sheet-head">
              <div>
                <h4 class="sheet-head__name">{name}</h4>
                <div class="sheet-head__meta"><RoleBadge role={user.role} /> <StatusBadge value={isActive ? 'active' : 'suspended'} /> {user.is_verified || user.email_verified ? <StatusBadge value="verified" label="Email verified" /> : <StatusBadge value="pending" label="Email not verified" />}</div>
              </div>
              <CopyText value={String(user.uid || uid)} label="Copy account ID" />
            </div>

            <KeyValues items={[
              ['Email', user.email], ['Phone', pick(user, ['phone', 'phone_number'])],
              ['Location', [user.city || user.lga, user.state, user.country].filter(Boolean).join(', ')],
              ['Joined', fmtDateTime(user.created_at)], ['Last updated', user.updated_at ? fmtDateTime(user.updated_at) : ''],
              ['Approval', user.approval_status ? human(user.approval_status) : ''],
              ['Token balance', walletRole ? `${fmtCount(user.token_balance)} tokens` : ''], ['Tokens expire', user.token_expiry ? fmtDate(user.token_expiry) : ''],
              ['Subscription', subscription ? `${human(subscription.plan)} · ${human(subscription.status)}` : 'None'], ['Subscription ends', subscription?.expires_at ? fmtDate(subscription.expires_at) : ''],
              ['Suspension reason', !isActive ? user.suspend_reason : ''],
            ]} />

            {extra.length ? (
              <details class="more">
                <summary>More profile fields ({extra.length})</summary>
                <KeyValues items={extra.map(([key, value]) => [human(key), /_at$|date/i.test(key) ? fmtDate(value as string) : safeUrl(value) ? <a href={safeUrl(value)} target="_blank" rel="noopener noreferrer">Open link</a> : String(value)])} />
              </details>
            ) : null}

            <div class="btn-row">
              <button type="button" class={`btn btn-sm ${panel === 'message' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPanel(panel === 'message' ? '' : 'message')}><i class="fas fa-envelope" aria-hidden="true"></i> Message</button>
              {walletRole ? <button type="button" class={`btn btn-sm ${panel === 'tokens' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setPanel(panel === 'tokens' ? '' : 'tokens')}><i class="fas fa-coins" aria-hidden="true"></i> Adjust tokens</button> : null}
              {!(user.is_verified || user.email_verified) ? <button type="button" class="btn btn-outline btn-sm" disabled={!!busy} onClick={() => simple('verify')}><Busy busy={busy === 'verify'} idle={<><i class="fas fa-circle-check" aria-hidden="true"></i> Mark email verified</>} /></button> : null}
              {isActive
                ? <button type="button" class="btn btn-warn-outline btn-sm" disabled={!!busy} onClick={() => setConfirm('suspend')}><i class="fas fa-user-lock" aria-hidden="true"></i> Suspend</button>
                : <button type="button" class="btn btn-success btn-sm" disabled={!!busy} onClick={() => simple('activate')}><Busy busy={busy === 'activate'} idle={<><i class="fas fa-user-check" aria-hidden="true"></i> Reactivate</>} /></button>}
              <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setConfirm('delete')}><i class="fas fa-trash" aria-hidden="true"></i> Delete</button>
            </div>

            {panel === 'message' ? (
              <form class="panel" onSubmit={sendMessage}>
                <Field id="ud-subject" label="Subject" value={subject} onChange={setSubject} placeholder="Message from EnejiStats Admin" maxLength={140} />
                <Field id="ud-message" label="Message" value={message} onChange={setMessage} rows={4} required maxLength={2000} hint="Delivered to the user's dashboard notifications and by email." />
                <div class="btn-row"><button type="submit" class="btn btn-primary btn-sm" disabled={!!busy || !message.trim()}><Busy busy={busy === 'message'} idle={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Send message</>} /></button></div>
              </form>
            ) : null}
            {panel === 'tokens' ? (
              <form class="panel" onSubmit={adjustTokens}>
                <div class="form-row">
                  <Field id="ud-kind" label="Adjustment" value={kind} onChange={(value) => setKind(value as 'credit' | 'debit')} options={[{ value: 'credit', label: 'Credit (add tokens)' }, { value: 'debit', label: 'Debit (remove tokens)' }]} />
                  <Field id="ud-amount" label="Tokens" type="number" min={1} step={1} inputMode="numeric" value={amount} onChange={setAmount} required />
                </div>
                <Field id="ud-reason" label="Reason" value={reason} onChange={setReason} required maxLength={200} hint={`Current balance: ${fmtCount(user.token_balance)} tokens. The reason is saved in the token ledger.`} />
                <div class="btn-row"><button type="submit" class={`btn btn-sm ${kind === 'debit' ? 'btn-danger' : 'btn-primary'}`} disabled={!!busy}><Busy busy={busy === 'tokens'} idle={kind === 'credit' ? 'Credit tokens' : 'Debit tokens'} /></button></div>
              </form>
            ) : null}
          </div>
        ) : null}
      </Live>
      {confirm ? (
        <ConfirmDialog title={confirm === 'delete' ? 'Delete account permanently' : 'Suspend account'} icon={confirm === 'delete' ? 'fa-trash' : 'fa-user-lock'} danger
          message={confirm === 'delete' ? `This permanently removes ${name}, their sign-in and their token wallet. It cannot be undone.` : `${name} will not be able to sign in until the account is reactivated.`}
          confirmLabel={confirm === 'delete' ? 'Delete account' : 'Suspend account'} reasonLabel={confirm === 'suspend' ? 'Reason (kept on the account record)' : undefined}
          busy={busy === confirm} onConfirm={confirmed} onCancel={() => setConfirm('')} />
      ) : null}
    </ModalDrawer>
  );
}
