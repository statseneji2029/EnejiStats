/** Subscription & Tokens — the scout's plan, token wallet and payment records. */
import { scoutApi } from '../api';
import DataTable from '../components/DataTable';
import PendingPayments from '../components/PendingPayments';
import { Loadable, SectionHead, Tag, type Tone } from '../components/ui';
import { first, formatDate, formatDateTime, naira, parse, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { Dict } from '../types';
import Countdown from '../components/Countdown';

const tone = (status: string): Tone => {
  const value = status.toLowerCase();
  if (/(active|approved|success|complete|paid|confirmed)/.test(value)) return 'green';
  if (/(pending|trial|await|review|submitted)/.test(value)) return 'amber';
  if (/(expired|cancel|reject|fail)/.test(value)) return 'red';
  return 'grey';
};

interface Row { id: string; date: string; item: string; amount: number; reference: string; status: string; method: string; }
const toRow = (doc: Dict, source: string): Row => ({
  id: `${source}-${first(doc._id, doc.tx_ref, doc.reference)}`, date: first(doc.created_at, doc.createdAt, doc.submitted_at),
  item: first(doc.description, doc.plan_key, doc.plan, doc.payment_type, doc.type) || 'Payment', amount: Number(doc.amount) || 0,
  reference: first(doc.tx_ref, doc.reference, doc.transaction_reference), status: first(doc.status) || 'recorded', method: first(doc.method, doc.gateway, doc.payment_method),
});

export default function SubscriptionTab({ active }: { active: boolean }) {
  const { uid, version, openWizard, toast, refresh } = useDash();
  const profile = useLoad((signal) => scoutApi.profile(uid, signal), [uid, version], active);
  const payments = useLoad((signal) => scoutApi.payments(uid, signal).then((data) => {
    const rows = [...(data.transactions || []).map((doc) => toRow(doc, 'tx')), ...(data.intents || []).map((doc) => toRow(doc, 'intent'))];
    const seen = new Set<string>();
    return rows.filter((row) => { const key = row.reference || row.id; if (seen.has(key)) return false; seen.add(key); return true; })
      .sort((a, b) => (parse(b.date)?.getTime() ?? 0) - (parse(a.date)?.getTime() ?? 0));
  }), [uid, version], active);

  return (
    <>
      {/* Payments started and not finished: continue or cancel them here. */}
      <PendingPayments active={active} refreshKey={version} onResume={openWizard} toast={toast} onChanged={refresh} />
      <div class="sc-columns">
        <div class="card">
          <SectionHead title="Subscription" icon="fa-crown" />
          <Loadable state={profile} label="Subscription">
            {({ profile: data }) => {
              const sub: Dict | null = data.subscription;
              const status = sub ? first(sub.status) || 'active' : first(data.subscription_status) || 'trial';
              const end = sub ? first(sub.expires_at, sub.end_date, sub.subscription_end_date) : first(data.trial_end_date, data.subscription_end_date);
              const endDate = parse(end);
              const days = endDate ? Math.ceil((endDate.getTime() - Date.now()) / 86400000) : null;
              return (
                <div class="sc-plan">
                  <div class="sc-plan__status">{titleCase(status)} <Tag tone={tone(status)}>{sub ? titleCase(first(sub.plan, sub.plan_key) || 'Subscription') : 'No paid plan'}</Tag></div>
                  <dl class="kv-grid sc-kv">
                    <dt class="kv-k">Started</dt><dd class="kv-v">{formatDate(sub ? first(sub.started_at, sub.start_date, sub.created_at) : data.created_at) || '—'}</dd>
                    <dt class="kv-k">{sub ? 'Ends' : 'Trial ends'}</dt><dd class="kv-v">{formatDate(end) || '—'}{days !== null ? (days >= 0 ? ` · ${days} day${days === 1 ? '' : 's'} left` : ' · ended') : ''}</dd>
                  </dl>
                  {endDate && days !== null && days >= 0 && days <= 14 ? <div class="countdown-row"><Countdown to={/T\d/.test(String(end)) ? endDate.getTime() : endDate.getTime() + 86399000} label={sub ? 'Ends in' : 'Trial ends in'} doneLabel="Ended" title={sub ? 'Your plan' : 'Your free trial'} detail="When this runs out, access to player reports and contact details stops. Renew before then to continue without a break." /></div> : null}
                  {days !== null && days <= 7 ? <p class="sc-reason">{days < 0 ? 'Your access has ended. Subscribe to keep searching and reporting.' : 'Your access ends soon.'}</p> : null}
                  <button type="button" class="btn btn-primary" onClick={() => openWizard('SUBSCRIPTION')}><i class="fas fa-credit-card" aria-hidden="true"></i> {sub ? 'Extend subscription' : 'Subscribe'}</button>
                </div>
              );
            }}
          </Loadable>
        </div>
        <div class="card">
          <SectionHead title="Token wallet" icon="fa-coins" note="Tokens pay for premium requests such as background checks and detailed statistics." />
          <Loadable state={profile} label="Token wallet">
            {({ profile: data }) => (
              <div class="sc-wallet">
                <div><span>Available</span><b>{Number(data.token_balance || 0).toLocaleString()}</b>{data.token_expiry ? <span>Expire {formatDate(data.token_expiry)}</span> : null}</div>
                <button type="button" class="btn btn-white" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-plus" aria-hidden="true"></i> Buy tokens</button>
              </div>
            )}
          </Loadable>
        </div>
      </div>
      <div class="card">
        <SectionHead title="Payment history" icon="fa-receipt" />
        <Loadable state={payments} label="Payment history">
          {(rows) => (
            <DataTable<Row> caption="Payment history" rows={rows} rowKey={(row) => row.id} pageSize={10} tableClass="sc-table"
              emptyIcon="fa-receipt" emptyTitle="No payments yet" emptyHint="Subscription and token payments are listed here once you make one."
              columns={[
                { key: 'date', header: 'Date', render: (row) => formatDateTime(row.date) || '—' },
                { key: 'item', header: 'Item', render: (row) => titleCase(row.item) },
                { key: 'amount', header: 'Amount', render: (row) => (row.amount ? naira(row.amount) : '—') },
                { key: 'method', header: 'Method', render: (row) => titleCase(row.method) || '—' },
                { key: 'reference', header: 'Reference', render: (row) => <span class="sc-mono">{row.reference || '—'}</span> },
                { key: 'status', header: 'Status', render: (row) => <Tag tone={tone(row.status)}>{titleCase(row.status)}</Tag> },
              ]} />
          )}
        </Loadable>
      </div>
    </>
  );
}
