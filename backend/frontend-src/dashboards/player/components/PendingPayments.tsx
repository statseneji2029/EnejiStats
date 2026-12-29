/**
 * EnejiStats Player Dashboard — payments in progress.
 *
 * Every payment that was started and not finished is listed here with what can be done
 * about it: continue it (back to the bank details, or back to the gateway checkout) or
 * cancel it completely — the server then removes the payment, its history line and its
 * notifications everywhere. A payment whose receipt is uploaded is shown as under review
 * and can no longer be cancelled. Unattended payments are cancelled automatically when
 * their window closes; the countdown says when.
 *
 * Endpoints (pricing_module.py):
 *   GET  /api/payment/intents/open
 *   POST /api/payment/intents/{reference}/resume
 *   POST /api/payment/intents/{reference}/cancel
 */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { apiCall, isAbortError } from '../api';
import type { PaymentKind, ToastType } from '../types';
import type { PaymentResume } from './PaymentWizard';
import './pending-payments.css';

/** Fired by the payment wizard whenever a payment is started, submitted or cancelled. */
const PAYMENTS_CHANGED_EVENT = 'enejistats:payments-changed';

export interface OpenPayment {
  id: string;
  reference: string;
  method: string;
  method_label: string;
  payment_type: string;
  plan: string;
  tokens: number;
  amount: number;
  item: string;
  stage: string;
  stage_label: string;
  has_receipt: boolean;
  can_resume: boolean;
  can_cancel: boolean;
  created_at: string;
  closes_at: string;
}

interface ResumeAnswer {
  action: 'bank_transfer' | 'redirect' | 'restart' | 'settled' | 'under_review';
  checkout_url?: string;
  intentId?: string;
  reference?: string;
  amount?: number;
  tokens?: number;
  plan?: string;
  payment_type?: string;
  method?: string;
  message?: string;
  intent?: OpenPayment;
}

export interface PendingPaymentsProps {
  /** Opens the payment wizard on the payment being continued. */
  onResume: (kind: PaymentKind, resume: PaymentResume) => void;
  toast: (message: string, type?: ToastType) => void;
  /** Called after a payment was cancelled or turned out to be settled, so balances and history reload. */
  onChanged?: () => void;
  /** Reload when this value changes (the dashboard's own refresh counter). */
  refreshKey?: unknown;
  /** Only load while the surrounding tab is on screen. */
  active?: boolean;
}

const money = (value: number): string => `\u20a6${(Number(value) || 0).toLocaleString('en-NG', { maximumFractionDigits: 0 })}`;
const kindOf = (payment: Pick<OpenPayment, 'payment_type'>): PaymentKind => (payment.payment_type === 'SUBSCRIPTION' ? 'SUBSCRIPTION' : 'TOKEN_PURCHASE');
const errorOf = (failure: unknown, fallback: string): string => (failure instanceof Error && failure.message ? failure.message : fallback);

const started = (iso: string): string => {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return '';
  return new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** "in 3 h 20 min" until an unattended payment is cancelled automatically. */
const timeLeft = (iso: string, now: number): string => {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return '';
  const minutes = Math.max(0, Math.round((at - now) / 60000));
  if (minutes <= 0) return 'any moment now';
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `in ${hours} h ${minutes % 60} min` : `in ${Math.floor(hours / 24)} d ${hours % 24} h`;
};

export default function PendingPayments({ onResume, toast, onChanged, refreshKey, active = true }: PendingPaymentsProps) {
  const [payments, setPayments] = useState<OpenPayment[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');            // reference of the payment an action is running on
  const [confirming, setConfirming] = useState(''); // reference of the payment waiting for "yes, cancel"
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const changed = useRef(onChanged);
  changed.current = onChanged;

  const reload = useCallback(() => setTick((value) => value + 1), []);

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    apiCall<{ intents?: OpenPayment[] }>('/api/payment/intents/open', { signal: controller.signal })
      .then((data) => { setPayments(Array.isArray(data?.intents) ? data.intents : []); setFailed(false); setNow(Date.now()); })
      .catch((failure) => { if (!isAbortError(failure)) setFailed(true); });
    return () => controller.abort();
  }, [active, tick, refreshKey]);

  // The wizard announces every change; the countdowns move once a minute.
  useEffect(() => {
    window.addEventListener(PAYMENTS_CHANGED_EVENT, reload);
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => { window.removeEventListener(PAYMENTS_CHANGED_EVENT, reload); window.clearInterval(timer); };
  }, [reload]);

  const resume = async (payment: OpenPayment) => {
    if (busy) return;
    setBusy(payment.reference);
    setConfirming('');
    try {
      const answer = await apiCall<ResumeAnswer>(`/api/payment/intents/${encodeURIComponent(payment.reference)}/resume`, { method: 'POST' });
      if (answer.action === 'redirect' && answer.checkout_url) { window.location.assign(answer.checkout_url); return; }
      if (answer.action === 'bank_transfer') {
        onResume(kindOf(payment), { intentId: answer.intentId, reference: answer.reference || payment.reference, amount: answer.amount ?? payment.amount, tokens: answer.tokens ?? payment.tokens, plan: answer.plan || payment.plan, item: payment.item });
      } else if (answer.action === 'restart') {
        if (answer.message) toast(answer.message, 'info');
        onResume(kindOf(payment), { plan: answer.plan || payment.plan, tokens: answer.tokens ?? payment.tokens, method: answer.method || payment.method, item: payment.item });
        reload();
      } else {
        toast(answer.message || 'This payment needs no further action.', answer.action === 'settled' ? 'success' : 'info');
        reload();
        changed.current?.();
      }
    } catch (failure) {
      toast(errorOf(failure, 'The payment could not be continued. Please try again.'), 'error');
      reload();
    } finally { setBusy(''); }
  };

  const cancel = async (payment: OpenPayment) => {
    if (busy) return;
    setBusy(payment.reference);
    try {
      const answer = await apiCall<{ message?: string }>(`/api/payment/intents/${encodeURIComponent(payment.reference)}/cancel`, { method: 'POST' });
      setPayments((current) => current.filter((row) => row.reference !== payment.reference));
      toast(answer?.message || 'Payment cancelled. Nothing was charged.', 'success');
      changed.current?.();
    } catch (failure) {
      toast(errorOf(failure, 'The payment could not be cancelled. Please try again.'), 'error');
      reload();
    } finally { setBusy(''); setConfirming(''); }
  };

  if (failed && !payments.length) {
    return (
      <section class="pp-card pp-card--error" aria-label="Payments in progress">
        <span><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Payments in progress could not be loaded.</span>
        <button type="button" class="pp-btn pp-btn--ghost" onClick={reload}>Try again</button>
      </section>
    );
  }
  if (!payments.length) return null;

  return (
    <section class="pp-card" aria-label="Payments in progress">
      <header class="pp-head">
        <h3 class="pp-title"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Payments in progress <span class="pp-count">{payments.length}</span></h3>
        <p class="pp-note">Continue a payment you started, or cancel it to remove it completely.</p>
      </header>
      <ul class="pp-list">
        {payments.map((payment) => {
          const working = busy === payment.reference;
          const asking = confirming === payment.reference;
          const review = payment.stage !== 'awaiting_payment';
          return (
            <li key={payment.reference} class={`pp-item ${review ? 'pp-item--review' : ''}`}>
              <div class="pp-main">
                <div class="pp-line">
                  <strong class="pp-amount">{money(payment.amount)}</strong>
                  <span class="pp-what">{payment.item}</span>
                  <span class={`pp-pill ${review ? 'pp-pill--review' : 'pp-pill--open'}`}>{payment.stage_label}</span>
                </div>
                <div class="pp-meta">
                  <span><i class={`fas ${payment.method === 'bank_transfer' ? 'fa-building-columns' : 'fa-credit-card'}`} aria-hidden="true"></i> {payment.method_label}</span>
                  <span class="pp-ref">{payment.reference}</span>
                  {started(payment.created_at) ? <span>Started {started(payment.created_at)}</span> : null}
                </div>
                {review
                  ? <p class="pp-hint"><i class="fas fa-shield-halved" aria-hidden="true"></i> Your receipt is with our team. You will be notified as soon as it is confirmed.</p>
                  : payment.closes_at ? <p class="pp-hint"><i class="fas fa-clock" aria-hidden="true"></i> Cancelled automatically {timeLeft(payment.closes_at, now)} if it is not completed.</p> : null}
              </div>
              {review ? null : asking ? (
                <div class="pp-actions" role="group" aria-label={`Cancel payment ${payment.reference}`}>
                  <span class="pp-ask">Cancel this payment completely?</span>
                  <button type="button" class="pp-btn pp-btn--danger" disabled={working} onClick={() => { void cancel(payment); }}>
                    {working ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Cancelling…</> : <><i class="fas fa-trash" aria-hidden="true"></i> Yes, cancel it</>}
                  </button>
                  <button type="button" class="pp-btn pp-btn--ghost" disabled={working} onClick={() => setConfirming('')}>Keep it</button>
                </div>
              ) : (
                <div class="pp-actions">
                  {payment.can_resume ? (
                    <button type="button" class="pp-btn pp-btn--primary" disabled={!!busy} onClick={() => { void resume(payment); }}>
                      {working ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Opening…</> : <><i class="fas fa-play" aria-hidden="true"></i> {payment.method === 'bank_transfer' ? 'Continue & upload receipt' : 'Continue payment'}</>}
                    </button>
                  ) : null}
                  {payment.can_cancel ? (
                    <button type="button" class="pp-btn pp-btn--ghost pp-btn--cancel" disabled={!!busy} onClick={() => setConfirming(payment.reference)}>
                      <i class="fas fa-xmark" aria-hidden="true"></i> Cancel payment
                    </button>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
