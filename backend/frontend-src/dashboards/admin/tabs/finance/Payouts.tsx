/** Payouts — DCO and supervisor payout requests with the bank details to pay into and the decision on each card. */
import { useEffect, useState } from 'preact/hooks';
import { financeApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Chips, CopyText, Field, Identity, KeyValues, Live, Pager, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { fmtDateTime, formatMoney, listOf, pick, text, toNumber } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Filter = 'pending' | 'approved' | 'rejected' | '';
const PAGE_SIZE = 12;
const idOf = (row: Dict) => String(pick(row, ['payout_id', '_id']));
const bankOf = (row: Dict): Dict => ({ ...(row.bank_details || row.bank || {}), ...row });

export default function Payouts({ active }: { active: boolean }) {
  const { toast, refreshQueue } = useAdmin();
  const [status, setStatus] = useState<Filter>('pending');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [approving, setApproving] = useState<Dict | null>(null);
  const [reference, setReference] = useState('');
  const [rejecting, setRejecting] = useState<Dict | null>(null);
  const { busy, run } = useAction(toast);
  useEffect(() => { setPage(1); }, [status, role]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await financeApi.payouts({ status, role, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['payouts', 'payout_requests']), total: toNumber(response.total) };
  }, [status, role, page], active);
  const after = () => { reload(); refreshQueue(); };

  const approve = async (event: Event) => {
    event.preventDefault();
    if (!approving) return;
    if (await run('approve', () => financeApi.approvePayout(idOf(approving), reference.trim()), 'Payout approved. The recipient has been notified.')) { setApproving(null); setReference(''); after(); }
  };
  const reject = async (reason: string) => {
    if (!rejecting) return;
    if (await run('reject', () => financeApi.rejectPayout(idOf(rejecting), reason), 'Payout rejected. The recipient has been notified.')) { setRejecting(null); after(); }
  };

  return (
    <Section title="Payout requests" icon="fa-money-bill-transfer" note="Pay the recipient first, then approve with the bank transfer reference." actions={<RefreshButton onClick={after} busy={loading} />}>
      <Chips<Filter> label="Payout status" active={status} onChange={setStatus} items={[{ id: 'pending', label: 'Pending' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Rejected' }, { id: '', label: 'All' }]} />
      <div class="toolbar">
        <select class="ad-select" aria-label="Recipient role" value={role} onChange={(event) => setRole(event.currentTarget.value)}>
          <option value="">All recipients</option><option value="dco">DCOs</option><option value="supervisor">Supervisors</option>
        </select>
      </div>
      <Live loading={loading} error={error} onRetry={reload} label="Loading payouts…" hasData={!!data}>
        {data?.rows.length ? (
          <div class="card-grid">
            {data.rows.map((row) => {
              const bank = bankOf(row);
              const state = String(row.status || 'pending').toLowerCase();
              const account = String(pick(bank, ['account_number', 'bank_account_number']));
              return (
                <article key={idOf(row)} class="item-card">
                  <header class="item-card__head">
                    <Identity name={text(row, ['user_name', 'name', 'account_name', 'user_id', 'dco_id', 'supervisor_id'], 'Recipient')} sub={<span class="ad-mono">{text(row, ['user_id', 'dco_id', 'supervisor_id'], '')}</span>} tone="gold" />
                    <span class="item-card__tags"><RoleBadge role={row.role || row.user_type} /><StatusBadge value={state} /></span>
                  </header>
                  <div class="item-card__figure">{formatMoney(row.amount, row.currency)}</div>
                  <KeyValues items={[
                    ['Bank', pick(bank, ['bank_name'])], ['Account name', pick(bank, ['account_name', 'bank_account_name'])],
                    ['Account number', account ? <CopyText value={account} label="Copy account number" /> : ''],
                    ['Requested', fmtDateTime(pick(row, ['created_at', 'requested_at']))],
                    ['Payout ID', <CopyText value={idOf(row)} label="Copy payout ID" />],
                    ['Transfer reference', state === 'approved' ? row.transaction_ref : ''], ['Approved', row.approved_at ? fmtDateTime(row.approved_at) : ''],
                    ['Rejection reason', state === 'rejected' ? row.rejection_reason : ''], ['Note', pick(row, ['note', 'notes'])],
                  ]} />
                  {state === 'pending' ? (
                    <footer class="item-card__actions">
                      <button type="button" class="btn btn-success btn-sm" disabled={!!busy} onClick={() => { setReference(''); setApproving(row); }}><i class="fas fa-check" aria-hidden="true"></i> Approve</button>
                      <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setRejecting(row)}><i class="fas fa-xmark" aria-hidden="true"></i> Reject</button>
                    </footer>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : <EmptyState icon="fa-circle-check" title={status ? `No ${status} payout requests` : 'No payout requests yet'} />}
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>

      {approving ? (
        <ModalDrawer title={<><i class="fas fa-circle-check" aria-hidden="true"></i> Approve payout</>} onClose={() => setApproving(null)} width={480}>
          <form onSubmit={approve}>
            <p class="confirm-dialog__message">Confirm that {formatMoney(approving.amount, approving.currency)} has been paid to {text(approving, ['user_name', 'name', 'account_name', 'user_id'], 'the recipient')}. They are notified that the payout was processed.</p>
            <Field id="po-ref" label="Bank transfer reference" value={reference} onChange={setReference} maxLength={80} placeholder="Reference from your bank" hint="Leave empty to let the system generate a reference." />
            <div class="btn-row btn-row--end">
              <button type="button" class="btn btn-outline" onClick={() => setApproving(null)}>Cancel</button>
              <button type="submit" class="btn btn-primary" disabled={busy === 'approve'}><Busy busy={busy === 'approve'} idle="Approve payout" /></button>
            </div>
          </form>
        </ModalDrawer>
      ) : null}
      {rejecting ? <ConfirmDialog title="Reject payout" icon="fa-circle-xmark" danger message={`Reject the ${formatMoney(rejecting.amount, rejecting.currency)} payout request. The recipient is told why.`} confirmLabel="Reject payout" reasonLabel="Reason shown to the recipient" reasonRequired busy={busy === 'reject'} onConfirm={reject} onCancel={() => setRejecting(null)} /> : null}
    </Section>
  );
}
