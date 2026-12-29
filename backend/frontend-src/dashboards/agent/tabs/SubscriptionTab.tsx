/** Subscription & Tokens — the current plan, the token wallet and every payment on record. */
import { agentApi, billingApi } from '../api';
import DataTable from '../components/DataTable';
import PendingPayments from '../components/PendingPayments';
import { Loadable, SectionHead, Tag } from '../components/ui';
import { formatDate, formatDateTime, naira, text, titleCase } from '../lib/format';
import { daysLeft } from '../lib/players';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { PaymentRow } from '../types';
import type { Tone } from '../components/ui';
import Countdown from '../components/Countdown';

/** An end date stored without a time runs until the end of that day. */
const planEnd = (value: string): number => { const at = new Date(value).getTime(); return /T\d/.test(value) ? at : at + 86399000; };

const statusTone = (status: string): Tone => {
  const value = status.toLowerCase();
  if (/(active|approved|success|complete|paid|granted)/.test(value)) return 'green';
  if (/(pending|trial|await|review|submitted)/.test(value)) return 'amber';
  if (/(expired|cancel|reject|fail)/.test(value)) return 'red';
  return 'grey';
};

export default function SubscriptionTab({ active }: { active: boolean }) {
  const { uid, version, openWizard, toast, refresh } = useDash();
  const plan = useLoad((signal) => billingApi.subscription(uid, signal), [uid, version], active);
  const wallet = useLoad((signal) => agentApi.tokens(uid, signal), [uid, version], active);
  const history = useLoad((signal) => billingApi.history(uid, signal), [uid, version], active);

  return (
    <>
      {/* Payments started and not finished: continue or cancel them here. */}
      <PendingPayments active={active} refreshKey={version} onResume={openWizard} toast={toast} onChanged={refresh} />
      <div class="ag-columns">
        <div class="card">
          <SectionHead title="Subscription" icon="fa-crown" />
          <Loadable state={plan} label="Subscription">
            {({ subscription }) => {
              const days = daysLeft(subscription.endDate);
              return (
                <div class="ag-plan">
                  <div class="ag-plan__status">{titleCase(subscription.status)} <Tag tone={statusTone(subscription.status)}>{subscription.plan ? titleCase(subscription.plan) : 'No plan selected'}</Tag></div>
                  <dl class="kv-grid ag-kv">
                    <dt class="kv-k">Started</dt><dd class="kv-v">{formatDate(subscription.startDate) || '—'}</dd>
                    <dt class="kv-k">{subscription.status === 'trial' ? 'Trial ends' : 'Renews / ends'}</dt>
                    <dd class="kv-v">{formatDate(subscription.endDate) || '—'}{days !== null ? (days >= 0 ? ` · ${days} day${days === 1 ? '' : 's'} left` : ' · ended') : ''}</dd>
                    {subscription.endDate && days !== null && days >= 0 && days <= 14 ? <><dt class="kv-k">Time left</dt><dd class="kv-v"><Countdown to={planEnd(subscription.endDate)} label={subscription.status === 'trial' ? 'Trial ends in' : 'Ends in'} doneLabel="Ended" title={subscription.status === 'trial' ? 'Your free trial' : 'Your plan'} detail="When this runs out, access to player reports and contact details stops. Renew before then to continue without a break." /></dd></> : null}
                    {subscription.grantNote ? <><dt class="kv-k">Note</dt><dd class="kv-v">{subscription.grantNote}</dd></> : null}
                  </dl>
                  {days !== null && days <= 7 ? <p class="ag-reason">{days < 0 ? 'Your access has ended. Renew to keep using discovery and proposals.' : 'Your access ends soon. Renew now to avoid interruption.'}</p> : null}
                  <button type="button" class="btn btn-primary" onClick={() => openWizard('SUBSCRIPTION')}><i class="fas fa-credit-card" aria-hidden="true"></i> {subscription.status === 'active' ? 'Extend subscription' : 'Subscribe'}</button>
                </div>
              );
            }}
          </Loadable>
        </div>
        <div class="card">
          <SectionHead title="Token wallet" icon="fa-coins" note="Tokens pay for match statistics. You can pass them to players under contract with you." />
          <Loadable state={wallet} label="Token wallet">
            {(data) => (
              <div class="ag-wallet">
                <div><span>Available</span><b>{(Number(data.balance) || 0).toLocaleString()}</b></div>
                {Number(data.locked) ? <div><span>Reserved</span><b>{Number(data.locked).toLocaleString()}</b></div> : null}
                <button type="button" class="btn btn-white" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-plus" aria-hidden="true"></i> Buy tokens</button>
              </div>
            )}
          </Loadable>
        </div>
      </div>
      <div class="card">
        <SectionHead title="Payment history" icon="fa-receipt" />
        <Loadable state={history} label="Payment history">
          {(data) => (
            <DataTable<PaymentRow> caption="Payment history" rows={data.payments} rowKey={(row, index) => `${row.reference}-${index}`} pageSize={10} tableClass="ag-table"
              emptyIcon="fa-receipt" emptyTitle="No payments yet" emptyHint="Subscription and token payments are listed here once you make one."
              columns={[
                { key: 'date', header: 'Date', render: (row) => formatDateTime(row.createdAt) || '—' },
                { key: 'item', header: 'Item', render: (row) => titleCase(row.plan) || '—' },
                { key: 'amount', header: 'Amount', render: (row) => (Number(row.amount) ? naira(row.amount) : '—') },
                { key: 'reference', header: 'Reference', render: (row) => <span class="ag-mono">{text(row.reference) || '—'}</span> },
                { key: 'status', header: 'Status', render: (row) => <Tag tone={statusTone(text(row.status))}>{titleCase(row.status) || 'Unknown'}</Tag> },
              ]} />
          )}
        </Loadable>
      </div>
    </>
  );
}
