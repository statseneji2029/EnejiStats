/**
 * Payments — payment intents and payment receipts as ONE card per payment.
 * The card shows the intent; once the customer uploads a receipt it appears
 * on the same card together with the Approve / Reject / Not-received buttons.
 * Every decision notifies the customer in their dashboard and by email.
 */
import { useEffect, useState } from 'preact/hooks';
import { financeApi, type PaymentAction } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Chips, CopyText, Identity, KeyValues, Kpi, Live, Pager, RefreshButton, Section } from '../../components/ui';
import { daysUntil, fmtCount, fmtDate, fmtDateTime, formatMoney, human, isImageUrl, listOf, pick, text, timeAgo, toNumber } from '../../lib/format';
import { useAction, useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { Dict, PaymentIntent } from '../../types';
import { autoClearsAt, canDecide, FILTER_STATUSES, isGateway, isSubscription, receiptUrl, STAGE_LABEL, STAGE_TONE, stageOf, trackerOf, type PaymentFilter } from './paymentLogic';
import Countdown from '../../components/Countdown';

const PAGE_SIZE = 12;
const STEPS = ['Payment started', 'Receipt uploaded', 'Decision'];
const refOf = (payment: PaymentIntent) => String(pick(payment, ['tx_ref', 'reference', 'transaction_ref', '_id']));

const ACTION_COPY: Record<PaymentAction, { title: string; label: string; icon: string; done: string }> = {
  approve: { title: 'Approve payment', label: 'Approve payment', icon: 'fa-circle-check', done: 'Payment approved. The customer has been credited and notified.' },
  reject: { title: 'Reject payment', label: 'Reject payment', icon: 'fa-circle-xmark', done: 'Payment rejected. The customer has been notified with your reason.' },
  'mark-pnr': { title: 'Mark payment as not received', label: 'Mark not received', icon: 'fa-triangle-exclamation', done: 'Marked as not received. The customer has been asked to check their transfer.' },
};

function itemLine(payment: PaymentIntent): string {
  if (isSubscription(payment)) return `${human(pick(payment, ['plan', 'selected_plan', 'selectedPlan'], 'Subscription'))} subscription`;
  const tokens = toNumber(payment.tokens);
  return tokens ? `${fmtCount(tokens)} ${tokens === 1 ? 'token' : 'tokens'}` : 'Token purchase';
}

function PaymentCard({ payment, onAction, onReceipt, busy }: { payment: PaymentIntent; onAction: (action: PaymentAction) => void; onReceipt: () => void; busy: boolean }) {
  const stage = stageOf(payment);
  const tracker = trackerOf(stage);
  const receipt = receiptUrl(payment);
  const settlement = (payment.settlement || {}) as Dict;
  // An intent still waiting for the customer is withdrawn automatically at this moment (never one with a receipt).
  const clearsAt = autoClearsAt(payment) || payment.expires_at;
  const expiresIn = daysUntil(clearsAt);
  const gateway = isGateway(payment);
  const decisionNote = pick(payment, ['rejection_reason', 'admin_note']);
  return (
    <article class={`pay-card pay-card--${STAGE_TONE[stage]}`}>
      <header class="pay-card__head">
        <div>
          <div class="pay-card__amount">{formatMoney(payment.amount, payment.currency)}</div>
          <div class="pay-card__item"><i class={`fas ${isSubscription(payment) ? 'fa-crown' : 'fa-coins'}`} aria-hidden="true"></i> {itemLine(payment)}</div>
        </div>
        <span class={`pill pill-${STAGE_TONE[stage]}`}>{stage === 'awaiting_receipt' && gateway ? 'Checkout not completed' : STAGE_LABEL[stage]}</span>
      </header>

      <ol class="tracker" aria-label="Payment progress">
        {STEPS.map((step, index) => <li key={step} class={`tracker__step tracker__step--${tracker[index]}`}><span class="tracker__dot" aria-hidden="true"></span><span>{step}</span></li>)}
      </ol>

      <div class="pay-card__who">
        <Identity name={text(payment, ['user_name'], 'Unknown account')} sub={<>{human(payment.role || payment.user_type) || 'User'}{payment.level ? ` · ${human(payment.level)}` : ''}</>} />
      </div>
      <KeyValues columns={2} items={[
        ['Reference', <CopyText value={refOf(payment)} label="Copy reference" />],
        ['Account ID', payment.user_id ? <CopyText value={String(payment.user_id)} label="Copy account ID" /> : ''],
        ['Email', payment.user_email || payment.email],
        ['Method', human(payment.method || 'bank_transfer')],
        ['Started', fmtDateTime(payment.created_at)],
        ['Receipt uploaded', pick(payment, ['submitted_at', 'uploaded_at']) ? fmtDateTime(pick(payment, ['submitted_at', 'uploaded_at'])) : ''],
        ['Decided', pick(payment, ['approved_at', 'rejected_at']) ? fmtDateTime(pick(payment, ['approved_at', 'rejected_at'])) : ''],
        ['Country', payment.country],
      ]} />

      <div class="pay-card__receipt">
        {receipt ? (
          <button type="button" class="receipt" onClick={onReceipt} aria-label="View uploaded receipt">
            {isImageUrl(receipt) ? <img src={receipt} alt="" loading="lazy" decoding="async" /> : <span class="receipt__file"><i class="fas fa-file-pdf" aria-hidden="true"></i></span>}
            <span class="receipt__text"><strong>Receipt uploaded</strong><small>{timeAgo(pick(payment, ['submitted_at', 'uploaded_at', 'updated_at']))} · click to view</small></span>
            <i class="fas fa-up-right-and-down-left-from-center" aria-hidden="true"></i>
          </button>
        ) : (
          <div class="receipt receipt--empty">
            <span class="receipt__file"><i class="fas fa-hourglass-half" aria-hidden="true"></i></span>
            <span class="receipt__text">
              <strong>{stage === 'expired' ? (gateway ? 'The checkout was not completed' : 'No receipt was uploaded') : stage === 'approved' ? (gateway ? 'Confirmed by the payment gateway' : 'Confirmed without a receipt') : gateway ? 'Waiting for the customer to finish the checkout' : 'Waiting for the customer’s receipt'}</strong>
              {stage === 'awaiting_receipt' && clearsAt ? <Countdown compact to={clearsAt} label="Removed automatically in" doneLabel="Being removed" title="Waiting for a receipt" detail="A payment that is still waiting for its receipt is removed by itself when this time runs out. Nothing is charged for it." /> : null}
              <small>{stage === 'awaiting_receipt' && expiresIn !== null ? 'The customer can still continue or cancel it. If nothing happens it is removed from this register automatically.' : stage === 'expired' ? 'Abandoned — it is removed on the next clean-up pass.' : 'Actions appear here once a receipt is uploaded'}</small>
            </span>
          </div>
        )}
      </div>

      {stage === 'approved' && (settlement.tokens_credited || settlement.subscription_plan) ? (
        <div class="info-note info-note--ok"><i class="fas fa-circle-check" aria-hidden="true"></i> {settlement.tokens_credited ? `${fmtCount(settlement.tokens_credited)} tokens credited to the wallet.` : `${human(settlement.subscription_plan)} subscription active${settlement.expires_at ? ` until ${fmtDate(settlement.expires_at)}` : ''}.`}</div>
      ) : null}
      {(stage === 'rejected' || stage === 'not_received') && decisionNote ? <div class="info-note info-note--bad"><strong>Reason given:</strong> {String(decisionNote)}</div> : null}
      {stage === 'processing' ? <div class="info-note"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> This payment is being settled. Refresh in a moment.</div> : null}

      {canDecide(payment) ? (
        <footer class="pay-card__actions">
          <button type="button" class="btn btn-success btn-sm" disabled={busy} onClick={() => onAction('approve')}><i class="fas fa-check" aria-hidden="true"></i> Approve</button>
          <button type="button" class="btn btn-danger btn-sm" disabled={busy} onClick={() => onAction('reject')}><i class="fas fa-xmark" aria-hidden="true"></i> Reject</button>
          <button type="button" class="btn btn-warn-outline btn-sm" disabled={busy} onClick={() => onAction('mark-pnr')}><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Not received</button>
        </footer>
      ) : null}
    </article>
  );
}

export default function Payments({ active }: { active: boolean }) {
  const { toast, refreshQueue } = useAdmin();
  const [filter, setFilter] = useState<PaymentFilter>('review');
  const [month, setMonth] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState<{ payment: PaymentIntent; action: PaymentAction } | null>(null);
  const [viewing, setViewing] = useState<PaymentIntent | null>(null);
  const term = useDebounced(search.trim());
  const { busy, run } = useAction(toast);
  useEffect(() => { setPage(1); }, [filter, month, term]);

  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await financeApi.payments({ status: FILTER_STATUSES[filter], month, search: term, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<PaymentIntent>(response, ['intents', 'payments']), total: toNumber(response.total), summary: (response.summary || {}) as Dict };
  }, [filter, month, term, page], active);

  const summary = data?.summary ?? {};
  const after = () => { reload(); refreshQueue(); };

  const decide = async (reason: string) => {
    if (!pending) return;
    const { payment, action } = pending;
    if (await run(action, () => financeApi.paymentAction(refOf(payment), action, reason), ACTION_COPY[action].done)) { setPending(null); setViewing(null); after(); }
  };

  const confirmMessage = (payment: PaymentIntent, action: PaymentAction): string => {
    const who = text(payment, ['user_name', 'user_id'], 'the customer');
    const amount = formatMoney(payment.amount, payment.currency);
    if (action === 'approve') return `Confirm that ${amount} from ${who} has arrived. This ${isSubscription(payment) ? `activates their ${itemLine(payment)}` : `credits ${itemLine(payment)} to their wallet`} and notifies them. It cannot be undone here.`;
    if (action === 'reject') return `Reject the ${amount} payment from ${who}. Nothing is credited, and they are told why.`;
    return `Record that the ${amount} transfer from ${who} has not reached the bank account. Nothing is credited, and they are asked to check their transfer.`;
  };

  return (
    <div class="stack">
      <div class="kpi-grid kpi-grid--4">
        <Kpi label="Needs review" value={fmtCount(summary.review)} icon="fa-receipt" tone="red" hint={summary.review_amount ? `${formatMoney(summary.review_amount)} to verify` : 'Receipts uploaded'} onClick={() => setFilter('review')} />
        <Kpi label="Awaiting receipt" value={fmtCount(summary.awaiting)} icon="fa-hourglass-half" tone="amber" hint="Customer has not uploaded yet" onClick={() => setFilter('awaiting')} />
        <Kpi label="Approved" value={fmtCount(summary.approved)} icon="fa-circle-check" tone="green" hint={summary.approved_amount ? formatMoney(summary.approved_amount) : undefined} onClick={() => setFilter('approved')} />
        <Kpi label="Rejected / not received" value={fmtCount(summary.declined)} icon="fa-circle-xmark" tone="violet" onClick={() => setFilter('declined')} />
      </div>

      <Section title="Payments" icon="fa-credit-card" note="Each card is one payment: the request, the uploaded receipt and the decision." actions={<RefreshButton onClick={after} busy={loading} />}>
        <Chips<PaymentFilter> label="Payment stage" active={filter} onChange={setFilter} items={[
          { id: 'review', label: 'Needs review', count: summary.review }, { id: 'awaiting', label: 'Awaiting receipt', count: summary.awaiting },
          { id: 'approved', label: 'Approved', count: summary.approved }, { id: 'declined', label: 'Rejected / not received', count: summary.declined }, { id: 'all', label: 'All', count: summary.total },
        ]} />
        <div class="toolbar">
          <div class="toolbar__search">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" value={search} placeholder="Search by reference or account ID" aria-label="Search payments" onInput={(event) => setSearch(event.currentTarget.value)} />
          </div>
          <label class="toolbar__field">Month <input type="month" class="ad-select" value={month} onInput={(event) => setMonth(event.currentTarget.value)} /></label>
          {month || search ? <button type="button" class="btn btn-ghost btn-sm" onClick={() => { setMonth(''); setSearch(''); }}>Clear</button> : null}
        </div>

        <Live loading={loading} error={error} onRetry={reload} label="Loading payments…" hasData={!!data}>
          {data?.rows.length ? (
            <div class="card-grid card-grid--wide">
              {data.rows.map((payment) => (
                <PaymentCard key={refOf(payment)} payment={payment} busy={!!busy} onAction={(action) => setPending({ payment, action })} onReceipt={() => setViewing(payment)} />
              ))}
            </div>
          ) : (
            <EmptyState icon={filter === 'review' ? 'fa-circle-check' : 'fa-receipt'}
              title={filter === 'review' ? 'No receipts are waiting for review' : 'No payments match these filters'}
              hint={filter === 'review' ? 'When a customer uploads a transfer receipt, the payment appears here with its action buttons.' : 'Try another stage, month or search.'} />
          )}
          <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
        </Live>
      </Section>

      {viewing ? (
        <ModalDrawer title={<><i class="fas fa-receipt" aria-hidden="true"></i> Receipt · {refOf(viewing)}</>} onClose={() => setViewing(null)} width={820}>
          <div class="receipt-view">
            {isImageUrl(receiptUrl(viewing))
              ? <img src={receiptUrl(viewing)} alt={`Payment receipt for ${refOf(viewing)}`} />
              : <div class="receipt-view__file"><i class="fas fa-file-pdf" aria-hidden="true"></i><p>This receipt is a document. Open it in a new tab to read it, then come back to decide.</p></div>}
          </div>
          <KeyValues columns={3} items={[['Customer', text(viewing, ['user_name', 'user_id'])], ['Expected amount', formatMoney(viewing.amount, viewing.currency)], ['For', itemLine(viewing)]]} />
          <div class="btn-row btn-row--end">
            <a class="btn btn-outline btn-sm" href={receiptUrl(viewing)} target="_blank" rel="noopener noreferrer"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i> Open in new tab</a>
            {canDecide(viewing) ? (
              <>
                <button type="button" class="btn btn-warn-outline btn-sm" disabled={!!busy} onClick={() => setPending({ payment: viewing, action: 'mark-pnr' })}>Not received</button>
                <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setPending({ payment: viewing, action: 'reject' })}>Reject</button>
                <button type="button" class="btn btn-success btn-sm" disabled={!!busy} onClick={() => setPending({ payment: viewing, action: 'approve' })}><Busy busy={busy === 'approve'} idle={<><i class="fas fa-check" aria-hidden="true"></i> Approve</>} /></button>
              </>
            ) : null}
          </div>
        </ModalDrawer>
      ) : null}

      {pending ? (
        <ConfirmDialog title={ACTION_COPY[pending.action].title} icon={ACTION_COPY[pending.action].icon} danger={pending.action !== 'approve'}
          message={confirmMessage(pending.payment, pending.action)} confirmLabel={ACTION_COPY[pending.action].label}
          reasonLabel={pending.action === 'approve' ? 'Internal note' : 'Reason shown to the customer'} reasonRequired={pending.action === 'reject'}
          busy={busy === pending.action} onConfirm={decide} onCancel={() => setPending(null)} />
      ) : null}
    </div>
  );
}
