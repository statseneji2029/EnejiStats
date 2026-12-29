/** Subscriptions & trials — every subscription with its remaining time, plus grant, extend, cancel and trial reminders. */
import { useEffect, useState } from 'preact/hooks';
import { financeApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable from '../../components/DataTable';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Chips, CopyText, Field, Live, Pager, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { daysUntil, fmtDate, human, listOf, pick, toNumber } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Filter = '' | 'active' | 'trial' | 'expired' | 'cancelled';
const PAGE_SIZE = 20;
const ROLES = ['', 'player', 'club', 'scout', 'agent', 'dco'];
const PLAN_DAYS: Record<string, number> = { monthly: 30, quarterly: 90, annual: 365 };

function Remaining({ row }: { row: Dict }) {
  const days = daysUntil(row.expires_at);
  if (days === null) return <span>—</span>;
  const status = String(row.status || '').toLowerCase();
  if (status === 'cancelled') return <span class="ad-muted">Cancelled</span>;
  if (days < 0) return <span class="text-bad">Ended {Math.abs(days)}d ago</span>;
  return <span class={days <= 7 ? 'text-warn' : 'text-ok'}>{days === 0 ? 'Ends today' : `${days}d left`}</span>;
}

export default function Subscriptions({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [status, setStatus] = useState<Filter>('active');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [granting, setGranting] = useState(false);
  const [grant, setGrant] = useState({ user_id: '', plan: 'monthly', days: '30', note: '' });
  const [extending, setExtending] = useState<Dict | null>(null);
  const [extendDays, setExtendDays] = useState('30');
  const [cancelling, setCancelling] = useState<Dict | null>(null);
  const [warning, setWarning] = useState(false);
  const { busy, run } = useAction(toast);
  useEffect(() => { setPage(1); }, [status, role]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await financeApi.subscriptions({ status, user_type: role, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['subscriptions']), total: toNumber(response.total) };
  }, [status, role, page], active);

  const uidOf = (row: Dict) => String(pick(row, ['user_id', 'unique_id', 'uid']));
  const submitGrant = async (event: Event) => {
    event.preventDefault();
    const days = Math.floor(Number(grant.days));
    if (!grant.user_id.trim() || !days || days < 1) { toast('Enter the account ID and a number of days.', 'warning'); return; }
    if (await run('grant', () => financeApi.grantSubscription({ user_id: grant.user_id.trim(), plan: grant.plan, days, note: grant.note.trim() || 'Admin grant' }), 'Subscription granted. The user has been notified.')) {
      setGranting(false); setGrant({ user_id: '', plan: 'monthly', days: '30', note: '' }); reload();
    }
  };
  const submitExtend = async (event: Event) => {
    event.preventDefault();
    const days = Math.floor(Number(extendDays));
    if (!extending || !days || days < 1) { toast('Enter how many days to add.', 'warning'); return; }
    if (await run('extend', () => financeApi.extendSubscription(uidOf(extending), days), `Subscription extended by ${days} days.`)) { setExtending(null); reload(); }
  };
  const cancel = async () => {
    if (!cancelling) return;
    if (await run('cancel', () => financeApi.cancelSubscription(uidOf(cancelling)), 'Subscription cancelled. The user has been notified.')) { setCancelling(null); reload(); }
  };
  const sendWarnings = async () => {
    if (await run('warn', () => financeApi.sendTrialWarnings(), 'Trial reminder emails are being sent.')) setWarning(false);
  };

  return (
    <Section title="Subscriptions & trials" icon="fa-crown" note="Paid plans, admin grants and free trials in one list."
      actions={<>
        <RefreshButton onClick={reload} busy={loading} />
        <button type="button" class="btn btn-outline btn-sm" onClick={() => setWarning(true)}><i class="fas fa-bell" aria-hidden="true"></i> Send trial reminders</button>
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setGranting(true)}><i class="fas fa-gift" aria-hidden="true"></i> Grant subscription</button>
      </>}>
      <Chips<Filter> label="Subscription status" active={status} onChange={setStatus} items={[{ id: 'active', label: 'Active' }, { id: 'trial', label: 'Trials' }, { id: 'expired', label: 'Expired' }, { id: 'cancelled', label: 'Cancelled' }, { id: '', label: 'All' }]} />
      <div class="toolbar">
        <select class="ad-select" aria-label="Role" value={role} onChange={(event) => setRole(event.currentTarget.value)}>
          {ROLES.map((item) => <option key={item} value={item}>{item ? human(item) : 'All roles'}</option>)}
        </select>
      </div>
      <Live loading={loading} error={error} onRetry={reload} label="Loading subscriptions…" hasData={!!data}>
        <DataTable<Dict> caption="Subscriptions" tableClass="ad-table" rows={data?.rows ?? []} rowKey={(row, index) => `${uidOf(row)}:${index}`}
          emptyIcon="fa-crown" emptyTitle={status ? `No ${status === 'trial' ? 'trial' : status} subscriptions` : 'No subscriptions yet'}
          columns={[
            { key: 'user', header: 'Account', render: (row) => <><strong>{row.user_name || 'Name not on record'}</strong><div><CopyText value={uidOf(row)} label="Copy account ID" /></div></> },
            { key: 'role', header: 'Role', render: (row) => <RoleBadge role={row.user_type || row.role} /> },
            { key: 'plan', header: 'Plan', render: (row) => <strong>{human(row.plan) || '—'}</strong> },
            { key: 'started', className: 'nowrap', header: 'Started', render: (row) => fmtDate(pick(row, ['started_at', 'created_at'])) },
            { key: 'ends', className: 'nowrap', header: 'Ends', render: (row) => fmtDate(row.expires_at) },
            { key: 'left', className: 'nowrap', header: 'Remaining', render: (row) => <Remaining row={row} /> },
            { key: 'source', header: 'Source', render: (row) => (row.granted_by ? 'Admin grant' : row.tx_ref ? <span class="ad-mono">{row.tx_ref}</span> : '—') },
            { key: 'status', className: 'nowrap', header: 'Status', render: (row) => <StatusBadge value={row.status} /> },
            { key: 'actions', header: 'Actions', render: (row) => (
              <div class="btn-row btn-row--tight">
                <button type="button" class="btn btn-outline btn-sm" onClick={() => { setExtendDays('30'); setExtending(row); }}>Extend</button>
                {String(row.status).toLowerCase() !== 'cancelled' ? <button type="button" class="btn btn-danger btn-sm" onClick={() => setCancelling(row)}>Cancel</button> : null}
              </div>
            ) },
          ]} />
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>

      {granting ? (
        <ModalDrawer title={<><i class="fas fa-gift" aria-hidden="true"></i> Grant subscription</>} onClose={() => setGranting(false)} width={520}>
          <form onSubmit={submitGrant}>
            <Field id="gr-uid" label="Account ID" value={grant.user_id} onChange={(value) => setGrant({ ...grant, user_id: value })} required placeholder="e.g. the player or club ID" hint="Copy it from the Users section." />
            <div class="form-row">
              <Field id="gr-plan" label="Plan" value={grant.plan} onChange={(value) => setGrant({ ...grant, plan: value, days: String(PLAN_DAYS[value] ?? grant.days) })} options={Object.keys(PLAN_DAYS)} />
              <Field id="gr-days" label="Days" type="number" min={1} step={1} inputMode="numeric" value={grant.days} onChange={(value) => setGrant({ ...grant, days: value })} required />
            </div>
            <Field id="gr-note" label="Note" value={grant.note} onChange={(value) => setGrant({ ...grant, note: value })} maxLength={200} placeholder="Why this is being granted" />
            <div class="btn-row btn-row--end">
              <button type="button" class="btn btn-outline" onClick={() => setGranting(false)}>Cancel</button>
              <button type="submit" class="btn btn-primary" disabled={busy === 'grant'}><Busy busy={busy === 'grant'} idle="Grant subscription" /></button>
            </div>
          </form>
        </ModalDrawer>
      ) : null}
      {extending ? (
        <ModalDrawer title={<><i class="fas fa-calendar-plus" aria-hidden="true"></i> Extend subscription</>} onClose={() => setExtending(null)} width={440}>
          <form onSubmit={submitExtend}>
            <p class="confirm-dialog__message">Add days to the {human(extending.plan)} plan of <strong>{extending.user_name || uidOf(extending)}</strong>. Days are added after the current end date ({fmtDate(extending.expires_at)}), or from today if it has already ended.</p>
            <Field id="ex-days" label="Days to add" type="number" min={1} step={1} inputMode="numeric" value={extendDays} onChange={setExtendDays} required />
            <div class="btn-row btn-row--end">
              <button type="button" class="btn btn-outline" onClick={() => setExtending(null)}>Cancel</button>
              <button type="submit" class="btn btn-primary" disabled={busy === 'extend'}><Busy busy={busy === 'extend'} idle="Extend" /></button>
            </div>
          </form>
        </ModalDrawer>
      ) : null}
      {cancelling ? <ConfirmDialog title="Cancel subscription" icon="fa-ban" danger message={`The ${human(cancelling.plan)} subscription of ${uidOf(cancelling)} ends now. The user is notified.`} confirmLabel="Cancel subscription" busy={busy === 'cancel'} onConfirm={cancel} onCancel={() => setCancelling(null)} /> : null}
      {warning ? <ConfirmDialog title="Send trial reminders" icon="fa-bell" message="Every account on a free trial is emailed how many days remain. Send the reminders now?" confirmLabel="Send reminders" busy={busy === 'warn'} onConfirm={sendWarnings} onCancel={() => setWarning(false)} /> : null}
    </Section>
  );
}
