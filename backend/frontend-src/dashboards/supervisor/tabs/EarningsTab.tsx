/** Earnings — balance from approved work, the pay rates used, and payout requests. */
import { useState } from 'preact/hooks';
import { financeApi } from '../api';
import DataTable, { type Column } from '../components/DataTable';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Metric, SectionHead, Stale, Tag } from '../components/Shared';
import { errorText, formatDate, formatDateTime, naira, titleCase } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useSupervisor } from '../state/useSupervisor';
import type { Earnings, Payout } from '../types';

export default function EarningsTab({ active }: { active: boolean }) {
  const { uid, versions, toast, goTab } = useSupervisor();
  const earnings = useLoad((signal) => financeApi.earnings(uid, signal), [uid, versions.earnings, versions.reviews], active);
  const payouts = useLoad((signal) => financeApi.payouts(uid, signal), [uid, versions.earnings], active);
  const account = useLoad((signal) => financeApi.account(uid, signal), [uid], active);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const data = earnings.data;
  if (!data) {
    if (earnings.error) return <div class="card"><EmptyState tone="error" title="Earnings could not be loaded" hint={earnings.error} onRetry={earnings.reload} /></div>;
    return <EnejiLoader label="Loading earnings…" />;
  }
  const waiting = (payouts.data ?? []).find((p) => p.status === 'pending');
  const hasAccount = !!account.data?.account_number;

  const request = async (event: Event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await financeApi.requestPayout(uid, Number(amount));
      toast('Payout request sent to the admin', 'success');
      setAmount('');
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setBusy(false);
      earnings.reload();
      payouts.reload();
    }
  };

  const activity: Column<Earnings['activities'][number]>[] = [
    { key: 'date', header: 'Approved', render: (r) => formatDate(r.date) },
    { key: 'match', header: 'Match', render: (r) => r.match },
    { key: 'officer', header: 'Officer', render: (r) => r.dco_name || '—' },
    { key: 'category', header: 'Category', render: (r) => r.category },
    { key: 'units', header: 'Units', render: (r) => r.units },
    { key: 'amount', header: 'Amount', render: (r) => <strong class="sv-money">{naira(r.amount)}</strong> },
  ];
  const history: Column<Payout>[] = [
    { key: 'date', header: 'Requested', render: (p) => formatDateTime(p.created_at) },
    { key: 'ref', header: 'Reference', render: (p) => <span class="sv-mono">{p.reference}</span> },
    { key: 'bank', header: 'Paid to', render: (p) => <>{p.bank_name}<div class="sv-muted">{p.account_name} · {p.account_number}</div></> },
    { key: 'amount', header: 'Amount', render: (p) => <strong>{naira(p.amount)}</strong> },
    { key: 'status', header: 'Status', render: (p) => <><Tag tone={p.status === 'rejected' ? 'red' : p.status === 'pending' || p.status === 'processing' ? 'amber' : 'green'}>{titleCase(p.status)}</Tag>{p.rejection_reason || p.admin_note ? <div class="sv-muted">{p.rejection_reason || p.admin_note}</div> : null}</> },
  ];

  return (
    <>
      {earnings.error ? <Stale error={earnings.error} onRetry={earnings.reload} /> : null}
      <div class="metrics-grid sv-metrics">
        <Metric icon="fa-wallet" label="Available to withdraw" value={naira(data.available_amount)} tone="good" />
        <Metric icon="fa-hourglass-half" label="Requested, not yet paid" value={naira(data.requested_amount)} />
        <Metric icon="fa-money-bill-transfer" label="Paid out" value={naira(data.paid_amount)} />
        <Metric icon="fa-sack-dollar" label="Total earned" value={naira(data.total_earned)} hint={`${data.approved_count} approved submissions`} />
      </div>

      <div class="sv-columns">
        <div class="card">
          <SectionHead icon="fa-paper-plane" title="Request a payout" />
          {!account.data && !account.error ? <EnejiLoader variant="inline" label="Loading your bank account…" /> : !hasAccount ? (
            <EmptyState compact icon="fa-building-columns" title="Add your bank account first">
              <button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('account', 'bank')}>Add bank account</button>
            </EmptyState>
          ) : waiting ? (
            <p class="info-note">Your request of {naira(waiting.amount)} ({waiting.reference}) is waiting for the admin. You can send another once it is decided.</p>
          ) : (
            <form onSubmit={request}>
              <p class="sv-muted">Paid to {account.data?.account_name}, {account.data?.bank_name}, {account.data?.account_number}</p>
              <div class="form-group">
                <label for="sv-payout">Amount (₦)</label>
                <input id="sv-payout" type="number" min="1" step="0.01" max={data.available_amount} required value={amount} onInput={(e) => setAmount((e.target as HTMLInputElement).value)} />
              </div>
              <div class="sv-actions">
                <button type="submit" class="btn btn-primary" disabled={busy || data.available_amount <= 0}>{busy ? 'Sending…' : 'Request payout'}</button>
                {data.available_amount > 0 ? <button type="button" class="btn btn-ghost btn-sm" onClick={() => setAmount(String(data.available_amount))}>All available</button> : null}
              </div>
              {data.available_amount <= 0 ? <p class="sv-muted">Approved work adds to your balance.</p> : null}
            </form>
          )}
        </div>
        <div class="card">
          <SectionHead icon="fa-tags" title={`Your rates (tier ${data.tier})`} note="Set by the admin, paid per approved unit" />
          <dl class="kv-grid">
            {Object.entries(data.rates).map(([key, value]) => <><dt class="kv-k">{key === 'club' ? 'Whole match' : titleCase(key)}</dt><dd class="kv-v">{naira(value)}</dd></>)}
          </dl>
        </div>
      </div>

      <div class="card">
        <SectionHead icon="fa-list-check" title="Approved work" />
        <DataTable<Earnings['activities'][number]> columns={activity} rows={data.activities} rowKey={(_, i) => i} caption="Approved work and amounts" pageSize={10} tableClass="sv-table"
          emptyIcon="fa-receipt" emptyTitle="No approved work yet" emptyHint="Each submission you approve appears here with its amount." />
      </div>
      <div class="card">
        <SectionHead icon="fa-clock-rotate-left" title="Payout requests" />
        {payouts.error ? <Stale error={payouts.error} onRetry={payouts.reload} /> : null}
        {!payouts.data ? <EnejiLoader variant="inline" /> : (
          <DataTable<Payout> columns={history} rows={payouts.data} rowKey={(p, i) => p.reference || i} caption="Payout requests" pageSize={10} tableClass="sv-table" emptyIcon="fa-money-check" emptyTitle="No payout requests yet" />
        )}
      </div>
    </>
  );
}
