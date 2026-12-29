// @ts-nocheck — ported verbatim from the shared EnejiStats payment wizard; behaviour is preserved line for line.
/**
 * EnejiStats Player Dashboard — payment wizard.
 *
 * Token top-up and subscription checkout in one accessible modal:
 * plan selection → gateway (OPay Checkout, Flutterwave or bank transfer)
 * → transfer details → receipt upload → confirmation.
 *
 * A payment that is started and left is never lost or left dangling: closing the
 * window mid-payment asks whether to finish later or cancel it completely, and a
 * payment left open can be continued from "Payments in progress" (the `resume` prop).
 *
 * Endpoints (pricing_module.py / public_routes.py):
 *   GET  /api/payment/gateways            GET  /api/token/pricing
 *   GET  /api/subscription/pricing        GET  /api/bank-details/active
 *   POST /api/payment/flutterwave/intent  POST /api/payment/opay/intent
 *   POST /api/payment/bank-transfer/intent
 *   POST /api/payment/bank-transfer/receipt
 *   POST /api/payment/intents/{reference}/cancel
 */
import { h } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { apiCall, bootstrap } from '../api';
import type { PaymentKind, ToastType } from '../types';
import './payment-wizard.css';

/** A payment started earlier that the wizard continues instead of starting a new one. */
export interface PaymentResume {
  /** Bank transfer already started: the wizard opens on the transfer details. */
  intentId?: string;
  reference?: string;
  amount?: number;
  tokens?: number;
  /** Plan or package key, pre-selected when the checkout has to be started again. */
  plan?: string;
  item?: string;
  /** Gateway to pre-select when the checkout has to be started again. */
  method?: string;
}

/** Fired whenever a payment is started, submitted or cancelled, so open-payment lists refresh. */
export const PAYMENTS_CHANGED_EVENT = 'enejistats:payments-changed';
const announceChange = () => { try { window.dispatchEvent(new CustomEvent(PAYMENTS_CHANGED_EVENT)); } catch (_) {} };

export interface PaymentWizardProps {
  type: PaymentKind;
  resume?: PaymentResume | null;
  role: string;
  level?: string;
  onClose: () => void;
  onComplete?: () => void;
  onError?: (message: string, type: ToastType) => void;
  onCopy?: (text: string) => void;
}

function usePaymentWizard(type: PaymentKind, role: string, level: string | undefined, onError: PaymentWizardProps["onError"], resume?: PaymentResume | null) {
  var requestJson = function (path, options) { return apiCall(path, options || {}); };
  var resuming = !!(resume && resume.intentId);
  var _s0  = useState(resuming ? 'TRANSFER_DETAILS' : 'PLAN_SELECT'),  step = _s0[0],  setStep = _s0[1];
  var _s1  = useState(false),          loading      = _s1[0],  setLoading      = _s1[1];
  var _s2  = useState(''),             error        = _s2[0],  setError        = _s2[1];
  var _s3  = useState([]),             plans        = _s3[0],  setPlans        = _s3[1];
  var _s4  = useState(null),           selectedPlan = _s4[0],  setSelectedPlan = _s4[1];
  var _s5  = useState(resuming ? String(resume.intentId) : ''), intentId = _s5[0], setIntentId = _s5[1];
  var _s6  = useState(resuming ? String(resume.reference || '') : ''), reference = _s6[0], setReference = _s6[1];
  var _s13 = useState(false),          cancelling   = _s13[0], setCancelling   = _s13[1];
  var _s7  = useState(null),           bankDetails  = _s7[0],  setBankDetails  = _s7[1];
  var _s8  = useState(null),           receiptFile  = _s8[0],  setReceiptFile  = _s8[1];
  var _s9  = useState(0),              uploadPct    = _s9[0],  setUploadPct    = _s9[1];
  var _s10 = useState(false),          dragOver     = _s10[0], setDragOver     = _s10[1];
  var _s11 = useState(''),                 gateway      = _s11[0], setGateway      = _s11[1];
  var _s12 = useState(['bank_transfer']), availableGateways = _s12[0], setAvailableGateways = _s12[1];
  useEffect(function () {
    var live = true;
    requestJson('/api/payment/gateways').then(function(data) {
      if (!live) return;
      var enabled = (data.gateways || []).filter(function(x){return x && x.available === true;}).map(function(x){return x.id;});
      if (!enabled.length) enabled = ['bank_transfer'];
      setAvailableGateways(enabled);
      // A checkout that has to be started again keeps the gateway the customer chose before.
      if (resume && resume.method && enabled.indexOf(resume.method) >= 0) setGateway(resume.method);
      else if (enabled.indexOf(gateway) < 0) setGateway(enabled[0]);
    }).catch(function(){
      if (live) { setAvailableGateways(['bank_transfer']); setGateway('bank_transfer'); }
    });
    return function(){live=false;};
  }, [role]);

  useEffect(function () {
    setLoading(true);
    setError('');
    var url = type === 'SUBSCRIPTION' ? '/api/subscription/pricing' : '/api/token/pricing';
    requestJson(url)
      .then(function (data) {
        var raw  = type === 'SUBSCRIPTION' ? (data.plans || []) : (data.packages || []);
        var list = raw.map(function (p) {
          var amt = p.amount || p.price || 0;
          return Object.assign({}, p, {
            label:  type === 'SUBSCRIPTION'
              ? (p.name || ((p.durationMonths || p.months || 1) + ' Month' +
                  ((p.durationMonths || p.months || 1) > 1 ? 's' : '')))
              : (p.label || (p.tokens + ' Token' + (p.tokens !== 1 ? 's' : ''))),
            key:    type === 'SUBSCRIPTION'
              ? (p.key || p.plan_id || ((p.durationMonths || p.months || 1) + '_MONTH'))
              : (p.key || ('tokens_' + p.tokens)),
            price:  amt,
            amount: amt,
          });
        });
        setPlans(list);
        // Continuing a payment: the plan it was started for stays selected.
        var wanted = null;
        if (resume) {
          wanted = list.filter(function (p) {
            return (resume.plan && (p.key === resume.plan || p.plan_id === resume.plan)) ||
                   (type !== 'SUBSCRIPTION' && resume.tokens && Number(p.tokens) === Number(resume.tokens));
          })[0] || null;
          if (!wanted && resuming) {
            wanted = { key: resume.plan || 'resumed', label: resume.item || 'Your payment', price: resume.amount || 0,
                       amount: resume.amount || 0, tokens: resume.tokens };
          }
        }
        // The amount of a transfer already started never changes, even if the price list has.
        if (wanted && resuming && resume.amount) wanted = Object.assign({}, wanted, { price: resume.amount, amount: resume.amount });
        if (wanted) setSelectedPlan(wanted);
        else if (list.length > 0) setSelectedPlan(list[0]);
        if (!resuming) setLoading(false);
      })
      .catch(function () {
        if (resuming) {
          // The transfer already exists; its own amount is shown even if the price list is unavailable.
          setSelectedPlan({ key: resume.plan || 'resumed', label: resume.item || 'Your payment',
                            price: resume.amount || 0, amount: resume.amount || 0, tokens: resume.tokens });
          return;
        }
        var message = 'Unable to load pricing. Please try again.';
        setError(message);
        if (onError) onError(message, 'error');
        setLoading(false);
      });
  }, [type, role, level]);

  // Continuing a bank transfer: go straight to the account details of the payment already started.
  useEffect(function () {
    if (!resuming) return;
    var live = true;
    setLoading(true);
    requestJson('/api/bank-details/active')
      .then(function (bd) {
        if (!live) return;
        if (!bd || !(bd.accountNumber || bd.account_number)) throw new Error('Bank transfer details are not configured. Please contact support.');
        setBankDetails(bd.bank_details || bd);
        setLoading(false);
      })
      .catch(function (err) {
        if (!live) return;
        var message = (err && err.message) || 'Bank details could not be loaded. Please try again.';
        setError(message);
        if (onError) onError(message, 'error');
        setLoading(false);
      });
    return function () { live = false; };
  }, []);

  // Cancel the payment completely: the server removes the intent, its history line and its notifications.
  var cancelPayment = useCallback(function () {
    if (!reference && !intentId) return Promise.resolve(true);
    setCancelling(true);
    setError('');
    return requestJson('/api/payment/intents/' + encodeURIComponent(reference || intentId) + '/cancel', { method: 'POST' })
      .then(function () { setCancelling(false); announceChange(); return true; })
      .catch(function (err) {
        var message = (err && err.message) || 'The payment could not be cancelled. Please try again.';
        setCancelling(false);
        setError(message);
        if (onError) onError(message, 'error');
        return false;
      });
  }, [reference, intentId, onError]);

  var createIntent = useCallback(function () {
    if (!selectedPlan) return;
    setLoading(true);
    setError('');
    var body = type === 'SUBSCRIPTION'
      ? { paymentType: 'SUBSCRIPTION', selectedPlan: selectedPlan.key, role: role,
          level: selectedPlan.level || level || undefined }
      : { paymentType: 'TOKEN_PURCHASE', selectedPlan: selectedPlan.key, role: role,
          level: selectedPlan.level || level || undefined, tokens: selectedPlan.tokens };
    // If the intent was already created but loading bank details failed, retry
    // only the bank-details request instead of creating duplicate intents.
    var intentPromise = intentId
      ? Promise.resolve({ intentId: intentId, reference: reference })
      : requestJson('/api/payment/bank-transfer/intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }).then(function (data) {
          var newId = data.intentId || data.intent_id || '';
          var newRef = data.reference || data.ref || data.tx_ref || '';
          if (!newId || !newRef) throw new Error('The payment service returned an incomplete payment reference.');
          setIntentId(newId);
          setReference(newRef);
          announceChange();
          return { intentId: newId, reference: newRef };
        });
    intentPromise
      .then(function () {
        return requestJson('/api/bank-details/active');
      })
      .then(function (bd) {
        if (!bd || !(bd.accountNumber || bd.account_number)) {
          throw new Error('Bank transfer details are not configured. Please contact support.');
        }
        setBankDetails(bd.bank_details || bd);
        setLoading(false);
        setStep('TRANSFER_DETAILS');
      })
      .catch(function (err) {
        var message = (err && err.message) || 'Unable to create payment intent. Please try again.';
        setError(message);
        if (onError) onError(message, 'error');
        setLoading(false);
      });
  }, [selectedPlan, type, role, level, onError, intentId, reference]);

  var createFlutterwaveCheckout = useCallback(function () {
    if (!selectedPlan) return;
    setLoading(true); setError('');
    var body = type === 'SUBSCRIPTION'
      ? {paymentType:'SUBSCRIPTION',selectedPlan:selectedPlan.key,role:role,level:selectedPlan.level||level||undefined}
      : {paymentType:'TOKEN_PURCHASE',selectedPlan:selectedPlan.key,role:role,level:selectedPlan.level||level||undefined,tokens:selectedPlan.tokens};
    requestJson('/api/payment/flutterwave/intent',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      .then(function(data){var url=data.checkout_url;if(!url)throw new Error('Flutterwave did not return a checkout URL.');setReference(data.reference||data.tx_ref||'');window.location.assign(url);})
      .catch(function(err){var message=(err&&err.message)||'Unable to start Flutterwave checkout.';setError(message);if(onError)onError(message,'error');setLoading(false);});
  },[selectedPlan,type,role,level,onError]);

  var createOpayCheckout = useCallback(function () {
    if (!selectedPlan) return;
    setLoading(true); setError('');
    var body = type === 'SUBSCRIPTION'
      ? { paymentType: 'SUBSCRIPTION', selectedPlan: selectedPlan.key, role: role, level: selectedPlan.level || level || undefined }
      : { paymentType: 'TOKEN_PURCHASE', selectedPlan: selectedPlan.key, role: role, level: selectedPlan.level || level || undefined, tokens: selectedPlan.tokens };
    requestJson('/api/payment/opay/intent', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)})
      .then(function(data) {
        var url = data.checkout_url || data.cashierUrl;
        if (!url) throw new Error('OPay did not return a checkout URL.');
        setReference(data.reference || data.tx_ref || '');
        window.location.assign(url);
      })
      .catch(function(err) {
        var message=(err&&err.message)||'Unable to start OPay Checkout.';
        setError(message); if(onError) onError(message,'error'); setLoading(false);
      });
  }, [selectedPlan,type,role,level,onError]);
  var goToUpload = useCallback(function () { setStep('RECEIPT_UPLOAD'); }, []);

  var handleFile = useCallback(function (file) {
    if (!file) return;
    var ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!['pdf', 'png', 'jpg', 'jpeg'].includes(ext)) {
      setError('Only PDF, PNG, JPG, JPEG files are allowed.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) { setError('File must be under 10 MB.'); return; }
    setError('');
    setReceiptFile(file);
  }, []);

  var uploadReceipt = useCallback(function () {
    if (!receiptFile || !intentId) return;
    setLoading(true);
    setError('');
    setUploadPct(0);
    var fd = new FormData();
    fd.append('intentId',    intentId);
    fd.append('receiptFile', receiptFile);
    var xhr = new XMLHttpRequest();
    xhr.open('POST', bootstrap.apiBase + '/payment/bank-transfer/receipt');
    xhr.withCredentials = true;
    // The dashboards use both cookie sessions and bearer-token auth. Attach
    // the shared token for every role; cookies remain enabled as a fallback.
    var receiptToken = null;
    try { receiptToken = localStorage.getItem('enejistats_token'); } catch (_) {}
    if (receiptToken) xhr.setRequestHeader('Authorization', 'Bearer ' + receiptToken);
    xhr.upload.onprogress = function (e) {
      if (e.lengthComputable) setUploadPct(Math.round(e.loaded / e.total * 100));
    };
    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        setUploadPct(100);
        setLoading(false);
        setStep('SUBMITTED');
        announceChange();
      } else {
        var message = 'Unable to upload receipt. Please try again.';
        try {
          var payload = JSON.parse(xhr.responseText || '{}');
          message = payload.detail || payload.message || message;
        } catch (_) {}
        setError(message);
        if (onError) onError(message, 'error');
        setLoading(false);
      }
    };
    xhr.onerror = function () {
      var message = 'Upload failed. Please try again.';
      setError(message);
      if (onError) onError(message, 'error');
      setLoading(false);
    };
    xhr.send(fd);
  }, [receiptFile, intentId, onError]);

  return {
    step: step, setStep: setStep, gateway:gateway, setGateway:setGateway, availableGateways:availableGateways,
    loading: loading, error: error, setError: setError,
    plans: plans, selectedPlan: selectedPlan, setSelectedPlan: setSelectedPlan,
    intentId: intentId, reference: reference, bankDetails: bankDetails,
    receiptFile: receiptFile, uploadPct: uploadPct,
    dragOver: dragOver, setDragOver: setDragOver,
    createIntent: createIntent, createOpayCheckout:createOpayCheckout, createFlutterwaveCheckout:createFlutterwaveCheckout, goToUpload: goToUpload,
    handleFile: handleFile, uploadReceipt: uploadReceipt,
    cancelPayment: cancelPayment, cancelling: cancelling, resuming: resuming,
  };
}

export default function PaymentWizard(props: PaymentWizardProps) {
  var type       = props.type;
  var role       = props.role;
  var onClose    = props.onClose;
  var onComplete = props.onComplete;
  var level      = props.level;
  var onError    = props.onError;
  var onCopy     = props.onCopy;
  var wiz        = usePaymentWizard(type, role, level, onError, props.resume);
  var fileRef    = useRef(null);
  var modalRef   = useRef(null);
  var _leave     = useState(false), leaving = _leave[0], setLeaving = _leave[1];

  // A bank transfer that has been started but has no receipt yet is still open.
  var paymentOpen = !!wiz.intentId && (wiz.step === 'TRANSFER_DETAILS' || wiz.step === 'RECEIPT_UPLOAD' || wiz.step === 'PLAN_SELECT');
  // Closing mid-payment never leaves the payment dangling silently: the customer decides.
  var requestClose = function () {
    if (wiz.loading && wiz.step === 'RECEIPT_UPLOAD') return;      // an upload is in flight
    if (paymentOpen) { setLeaving(true); return; }
    onClose();
  };
  var requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  var finishLater = function () {
    if (onError) onError('Your payment is saved. Continue or cancel it any time under Payments in progress.', 'info');
    onClose();
  };
  var cancelAndClose = function () {
    wiz.cancelPayment().then(function (done) {
      if (!done) return;
      if (onError) onError('Payment cancelled. Nothing was charged.', 'success');
      onClose();
    });
  };

  // Accessible dialog behaviour: Escape closes, focus moves in and returns to the opener.
  useEffect(function () {
    var opener = document.activeElement;
    document.body.classList.add('modal-open');
    if (modalRef.current) modalRef.current.focus();
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); requestCloseRef.current(); } }
    document.addEventListener('keydown', onKey);
    return function () {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
      if (opener && opener.focus) opener.focus();
      announceChange();
    };
  }, []);

  var STEP_LABELS = ['Select Plan', 'Bank Transfer', 'Upload Receipt', 'Done'];
  var STEP_KEYS   = ['PLAN_SELECT', 'TRANSFER_DETAILS', 'RECEIPT_UPLOAD', 'SUBMITTED'];
  var curIdx      = STEP_KEYS.indexOf(wiz.step);

  var pwCopy = useCallback(function (text) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(function () {});
    } else {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (onCopy) onCopy(text);
  }, [onCopy]);

  var onDrop     = useCallback(function (e) {
    e.preventDefault();
    wiz.setDragOver(false);
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) wiz.handleFile(f);
  }, [wiz.handleFile]);
  var onDragOver  = useCallback(function (e) { e.preventDefault(); wiz.setDragOver(true);  }, []);
  var onDragLeave = useCallback(function ()  { wiz.setDragOver(false); }, []);

  // ── Step indicator ──────────────────────────────────────────
  var stepBar = h('div', { className: 'pw-step-bar' },
    STEP_LABELS.map(function (label, i) {
      var cls = 'pw-step-item' +
        (i === curIdx ? ' pw-step-active' : i < curIdx ? ' pw-step-done' : '');
      return h('div', { key: i, className: cls },
        h('div', { className: 'pw-step-dot' },
          i < curIdx ? h('i', { className: 'fas fa-check' }) : (i + 1)),
        h('div', { className: 'pw-step-label' }, label));
    })
  );

  var errDiv = wiz.error
    ? h('div', { className: 'pw-error' },
        h('i', { className: 'fas fa-exclamation-triangle' }), ' ', wiz.error)
    : null;

  // ── STEP 1: PLAN_SELECT ─────────────────────────────────────
  var stepPlanSelect = null;
  if (wiz.step === 'PLAN_SELECT') {
    var planListContent;
    if (wiz.loading) {
      planListContent = h('div', { className: 'pw-loading' },
        h('i', { className: 'fas fa-spinner fa-spin' }), ' Loading pricing…');
    } else if (!wiz.plans.length) {
      planListContent = h('div', { className: 'pw-error' }, 'No plans available. Please refresh.');
    } else {
      planListContent = h('div', null,
        h('div', { className: 'pw-plan-list' },
          wiz.plans.map(function (plan) {
            var isSel = wiz.selectedPlan && wiz.selectedPlan.key === plan.key;
            return h('label', {
              key: plan.key,
              className: 'pw-plan-radio' + (isSel ? ' pw-plan-selected' : ''),
            },
              h('input', {
                type: 'radio', name: 'pw_plan', value: plan.key,
                checked: !!isSel,
                disabled: !!wiz.intentId,
                onChange: function () { if (!wiz.intentId) wiz.setSelectedPlan(plan); },
              }),
              h('div', { className: 'pw-plan-info' },
                h('div', { className: 'pw-plan-name' }, plan.label),
                plan.bonus
                  ? h('div', { className: 'pw-plan-bonus' },
                      h('i', { className: 'fas fa-tag' }), ' ', plan.bonus)
                  : null),
              h('div', { className: 'pw-plan-price' },
                '\u20a6' + (plan.price || plan.amount || 0).toLocaleString())
            );
          })
        ),
        h('div', {className:'pw-gateway-choice', style:'margin-top:1rem;display:flex;gap:.6rem;flex-wrap:wrap;'},
          [['opay','OPay Checkout'],['flutterwave','Flutterwave'],['bank_transfer','Bank Transfer']].filter(function(opt){return wiz.availableGateways.indexOf(opt[0])>=0;}).map(function(opt){return h('label',{key:opt[0],style:'display:flex;align-items:center;gap:.4rem;border:1px solid #d7deea;border-radius:9px;padding:.65rem .8rem;cursor:pointer;'},h('input',{type:'radio',name:'pw_gateway',value:opt[0],checked:wiz.gateway===opt[0],onChange:function(){wiz.setGateway(opt[0]);}}),opt[1]);})
        ),
        h('div', { className: 'pw-btn-row', style: 'margin-top:1rem;' },
          h('button', {
            className: 'btn btn-outline',
            disabled: wiz.loading,
            onClick: requestClose,
          }, h('i', { className: 'fas fa-times' }), ' Cancel'),
          h('button', {
            className: 'btn btn-primary',
            disabled: !wiz.selectedPlan || wiz.loading,
            onClick: wiz.gateway==='opay'?wiz.createOpayCheckout:(wiz.gateway==='flutterwave'?wiz.createFlutterwaveCheckout:wiz.createIntent),
          },
            wiz.loading
              ? [h('i', { className: 'fas fa-spinner fa-spin' }), ' Connecting…']
              : (wiz.gateway==='opay'?[h('i', { className: 'fas fa-wallet' }), ' Continue to OPay']:(wiz.gateway==='flutterwave'?[h('i', { className: 'fas fa-credit-card' }), ' Continue to Flutterwave']:[h('i', { className: 'fas fa-university' }), ' Bank Transfer'])))
        )
      );
    }
    stepPlanSelect = planListContent;
  }

  // ── STEP 2: TRANSFER_DETAILS ────────────────────────────────
  var stepTransfer = null;
  if (wiz.step === 'TRANSFER_DETAILS') {
    if (wiz.loading) {
      stepTransfer = h('div', { className: 'pw-loading' },
        h('i', { className: 'fas fa-spinner fa-spin' }), ' Loading bank details…');
    } else {
      var bd       = wiz.bankDetails || {};
      var acctNum  = bd.accountNumber || bd.account_number || '\u2014';
      var bankName = bd.bankName || bd.bank_name || bd.bank || '\u2014';
      var acctName = bd.accountName || bd.account_name || '\u2014';
      var amount   = (wiz.selectedPlan && (wiz.selectedPlan.price || wiz.selectedPlan.amount)) || 0;
      stepTransfer = h('div', null,
        h('div', { className: 'pw-bank-details' },
          [
            ['Reference Number', h('span', null,
              h('span', { className: 'pw-reference' }, wiz.reference),
              h('button', { className: 'copy-btn', onClick: function () { pwCopy(wiz.reference); } },
                h('i', { className: 'fas fa-copy' }), ' Copy'))],
            ['Bank Name',        bankName],
            ['Account Name',     acctName],
            ['Account Number',   h('span', null,
              h('span', null, acctNum),
              h('button', { className: 'copy-btn', onClick: function () { pwCopy(acctNum); } },
                h('i', { className: 'fas fa-copy' }), ' Copy'))],
            ['Amount',           h('span', { style: 'color:var(--primary);font-weight:800;' },
              '\u20a6' + amount.toLocaleString())],
          ].map(function (row) {
            return h('div', { key: row[0], className: 'pw-bank-row' },
              h('span', { className: 'pw-bank-label' }, row[0]),
              h('span', { className: 'pw-bank-value-wrap' }, row[1]));
          })
        ),
        h('div', { className: 'pw-notice' },
          h('i', { className: 'fas fa-exclamation-triangle' }),
          ' Use reference ', h('strong', null, wiz.reference), ' in your transfer narration.'),
        h('div', { className: 'pw-btn-row' },
          h('button', {
            className: 'btn btn-outline',
            onClick: function () { setLeaving(true); },
          }, h('i', { className: 'fas fa-ban' }), ' Cancel Payment'),
          h('button', { className: 'btn btn-primary', disabled: !wiz.bankDetails, onClick: wiz.goToUpload },
            h('i', { className: 'fas fa-check' }), ' I Have Made Payment')
        )
      );
    }
  }

  // ── STEP 3: RECEIPT_UPLOAD ──────────────────────────────────
  var stepUpload = null;
  if (wiz.step === 'RECEIPT_UPLOAD') {
    var dropCls  = 'pw-drop-zone' + (wiz.dragOver ? ' pw-drop-active' : '');
    var dropInner = wiz.receiptFile
      ? h('div', null,
          h('i', { className: 'fas fa-file-alt',
            style: 'font-size:2rem;color:var(--primary);display:block;margin-bottom:.4rem;' }),
          h('div', { style: 'font-weight:700;font-size:.9rem;' }, wiz.receiptFile.name),
          h('div', { style: 'font-size:.78rem;color:#64748b;' },
            (wiz.receiptFile.size / 1024).toFixed(1) + ' KB'))
      : h('div', null,
          h('i', { className: 'fas fa-cloud-upload-alt',
            style: 'font-size:2.5rem;color:#94a3b8;display:block;margin-bottom:.4rem;' }),
          h('div', { style: 'font-weight:600;color:#64748b;' }, 'Drag & drop or click to select'),
          h('div', { style: 'font-size:.78rem;color:#94a3b8;margin-top:.25rem;' },
            'PDF, PNG, JPG, JPEG \u2014 max 10 MB'));
    var progressBar = (wiz.uploadPct > 0 && wiz.uploadPct < 100)
      ? h('div', null,
          h('div', { className: 'pw-progress-wrap' },
            h('div', { className: 'pw-progress-bar', style: 'width:' + wiz.uploadPct + '%;' })),
          h('div', { style: 'font-size:.78rem;color:#64748b;text-align:center;margin-top:.25rem;' },
            wiz.uploadPct + '% uploaded'))
      : null;
    stepUpload = h('div', null,
      h('div', { style: 'font-size:.85rem;font-weight:700;color:#374151;margin-bottom:.75rem;' },
        'Upload your payment receipt (PDF, PNG, JPG \u2014 max 10 MB)'),
      h('div', {
        className: dropCls,
        onDragOver: onDragOver, onDragLeave: onDragLeave, onDrop: onDrop,
        onClick: function () { fileRef.current && fileRef.current.click(); },
      }, dropInner),
      h('input', {
        ref: fileRef, type: 'file', accept: '.pdf,.png,.jpg,.jpeg',
        style: 'display:none;',
        onChange: function (e) { wiz.handleFile(e.target.files && e.target.files[0]); },
      }),
      progressBar,
      errDiv,
      h('div', { className: 'pw-btn-row' },
        h('button', {
          className: 'btn btn-outline',
          disabled: wiz.loading,
          onClick: function () { wiz.setStep('TRANSFER_DETAILS'); },
        }, h('i', { className: 'fas fa-arrow-left' }), ' Back'),
        h('button', {
          className: 'btn btn-primary',
          disabled: !wiz.receiptFile || wiz.loading,
          onClick: wiz.uploadReceipt,
        },
          wiz.loading
            ? [h('i', { className: 'fas fa-spinner fa-spin' }), ' Uploading ' + wiz.uploadPct + '%…']
            : [h('i', { className: 'fas fa-upload' }), ' Submit Receipt'])
      )
    );
  }

  // ── STEP 4: SUBMITTED ───────────────────────────────────────
  var stepDone = null;
  if (wiz.step === 'SUBMITTED') {
    stepDone = h('div', { style: 'text-align:center;padding:1.5rem 0;' },
      h('i', { className: 'fas fa-check-circle',
        style: 'font-size:3.5rem;color:#22c55e;display:block;margin-bottom:1rem;' }),
      h('div', { style: 'font-size:1.25rem;font-weight:800;margin-bottom:.5rem;' },
        'Receipt Submitted!'),
      h('div', { style: 'font-size:.85rem;color:#64748b;margin-bottom:.5rem;' },
        'Reference: ', h('strong', { style: 'color:var(--primary);' }, wiz.reference || '\u2014')),
      h('p', { style: 'font-size:.82rem;color:#64748b;margin-bottom:1.5rem;' },
        'Your payment will be reviewed within 24\u201348 hours and your account updated.'),
      h('button', {
        className: 'btn btn-primary',
        style: 'max-width:200px;margin:0 auto;',
        onClick: function () { if (onComplete) onComplete(); if (onClose) onClose(); },
      }, h('i', { className: 'fas fa-check' }), ' Done')
    );
  }

  // ── Leaving with a payment still open ───────────────────────
  var leavePanel = h('div', { className: 'pw-leave', role: 'alertdialog', 'aria-labelledby': 'pw-leave-title' },
    h('div', { className: 'pw-leave-icon' }, h('i', { className: 'fas fa-circle-question' })),
    h('div', { className: 'pw-leave-title', id: 'pw-leave-title' }, 'This payment is not finished'),
    h('p', { className: 'pw-leave-text' },
      'Reference ', h('strong', { className: 'pw-reference' }, wiz.reference || '\u2014'),
      '. If you have already made the transfer, keep it and upload your receipt. If you will not pay, cancel it so it is removed completely.'),
    h('div', { className: 'pw-leave-actions' },
      h('button', { type: 'button', className: 'btn btn-primary', disabled: wiz.cancelling, onClick: function () { setLeaving(false); } },
        h('i', { className: 'fas fa-arrow-left' }), ' Continue Payment'),
      h('button', { type: 'button', className: 'btn btn-outline', disabled: wiz.cancelling, onClick: finishLater },
        h('i', { className: 'fas fa-clock' }), ' Finish Later'),
      h('button', { type: 'button', className: 'btn btn-outline pw-leave-cancel', disabled: wiz.cancelling, onClick: cancelAndClose },
        wiz.cancelling
          ? [h('i', { className: 'fas fa-spinner fa-spin' }), ' Cancelling\u2026']
          : [h('i', { className: 'fas fa-trash' }), ' Cancel Payment'])
    ),
    h('p', { className: 'pw-leave-hint' },
      'A payment left without a receipt is cancelled automatically after 48 hours.')
  );

  // ── Modal shell ─────────────────────────────────────────────
  var title = type === 'SUBSCRIPTION' ? 'Subscribe' : 'Buy Tokens';
  return h('div', { className: 'pw-overlay' },
    h('div', { className: 'pw-modal', ref: modalRef, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pw-dialog-title', tabIndex: -1 },
      h('div', { className: 'pw-header' },
        h('div', { className: 'pw-title', id: 'pw-dialog-title' },
          h('i', { className: type === 'SUBSCRIPTION'
            ? 'fas fa-credit-card' : 'fas fa-coins' }), ' ', title),
        h('button', { type: 'button', className: 'pw-close', 'aria-label': 'Close payment window', onClick: requestClose }, '\u00d7')
      ),
      h('div', { className: 'pw-body' },
        stepBar,
        wiz.step !== 'RECEIPT_UPLOAD' || leaving ? errDiv : null,   // step 3 shows errDiv inline
        leaving ? leavePanel : null,
        leaving ? null : stepPlanSelect,
        leaving ? null : stepTransfer,
        leaving ? null : stepUpload,
        leaving ? null : stepDone
      )
    )
  );
}
