/* EnejiStats shared payment/top-up wizard.
 * Single reusable modal + workflow implementation used by Player, Scout,
 * Agent, Match Centre and Club dashboard entry points.
 * Dashboard-specific identity is supplied through props (type, role, callbacks).
 */
(function (global) {
  'use strict';
  var preact = global.preact;
  var hooks = global.preactHooks;
  if (!preact || !hooks) {
    console.error('[ABUPaymentWizard] Preact and Preact Hooks must load before this module.');
    return;
  }
  var h = preact.h;
  var useState = hooks.useState;
  var useEffect = hooks.useEffect;
  var useCallback = hooks.useCallback;
  var useRef = hooks.useRef;

function usePaymentWizard(type, role, level, onError) {
  var isClub = String(role || '').toUpperCase() === 'CLUB';
  var clubApi = isClub && global.EnejiStatsAPI && global.EnejiStatsAPI.apiCall;
  function requestJson(path, options) {
    options = options || {};
    if (clubApi) {
      var clubPath = path.replace(/^\/api(?=\/)/, '');
      return clubApi(clubPath, options);
    }
    var requestOptions = Object.assign({ credentials: 'include' }, options);
    requestOptions.headers = Object.assign({}, options.headers || {});
    try {
      var authToken = localStorage.getItem('enejistats_token');
      if (authToken && !requestOptions.headers.Authorization && !requestOptions.headers.authorization) {
        requestOptions.headers.Authorization = 'Bearer ' + authToken;
      }
    } catch (_) {}
    return fetch(path, requestOptions).then(function (response) {
      if (response.ok) return response.json();
      return response.json().catch(function () { return {}; }).then(function (payload) {
        throw new Error(payload.detail || payload.message || ('Payment request failed (HTTP ' + response.status + ').'));
      });
    });
  }
  var _s0  = useState('PLAN_SELECT'),  step         = _s0[0],  setStep         = _s0[1];
  var _s1  = useState(false),          loading      = _s1[0],  setLoading      = _s1[1];
  var _s2  = useState(''),             error        = _s2[0],  setError        = _s2[1];
  var _s3  = useState([]),             plans        = _s3[0],  setPlans        = _s3[1];
  var _s4  = useState(null),           selectedPlan = _s4[0],  setSelectedPlan = _s4[1];
  var _s5  = useState(''),             intentId     = _s5[0],  setIntentId     = _s5[1];
  var _s6  = useState(''),             reference    = _s6[0],  setReference    = _s6[1];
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
      if (enabled.indexOf(gateway) < 0) setGateway(enabled[0]);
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
        if (list.length > 0) setSelectedPlan(list[0]);
        setLoading(false);
      })
      .catch(function () {
        var message = 'Unable to load pricing. Please try again.';
        setError(message);
        if (onError) onError(message, 'error');
        setLoading(false);
      });
  }, [type, role, level]);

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
      .then(function(data){var url=data.checkout_url;if(!url)throw new Error('Flutterwave did not return a checkout URL.');setReference(data.reference||data.tx_ref||'');global.location.assign(url);})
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
        global.location.assign(url);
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
    xhr.open('POST', '/api/payment/bank-transfer/receipt');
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
  };
}

function PaymentWizard(props) {
  var type       = props.type;
  var role       = props.role;
  var onClose    = props.onClose;
  var onComplete = props.onComplete;
  var level      = props.level;
  var onError    = props.onError;
  var onCopy     = props.onCopy;
  var wiz        = usePaymentWizard(type, role, level, onError);
  var fileRef    = useRef(null);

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
            onClick: onClose,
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
            onClick: function () { wiz.setStep('PLAN_SELECT'); },
          }, h('i', { className: 'fas fa-arrow-left' }), ' Back'),
          h('button', { className: 'btn btn-primary', onClick: wiz.goToUpload },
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

  // ── Modal shell ─────────────────────────────────────────────
  var title = type === 'SUBSCRIPTION' ? 'Subscribe' : 'Buy Tokens';
  return h('div', { className: 'pw-overlay' },
    h('div', { className: 'pw-modal' },
      h('div', { className: 'pw-header' },
        h('div', { className: 'pw-title' },
          h('i', { className: type === 'SUBSCRIPTION'
            ? 'fas fa-credit-card' : 'fas fa-coins' }), ' ', title),
        h('button', { className: 'pw-close', onClick: onClose }, '\u00d7')
      ),
      h('div', { className: 'pw-body' },
        stepBar,
        wiz.step !== 'RECEIPT_UPLOAD' ? errDiv : null,   // step 3 shows errDiv inline
        stepPlanSelect,
        stepTransfer,
        stepUpload,
        stepDone
      )
    )
  );
}

  function chooseTopupGateway(gateways) {
    var choices = (gateways || []).filter(function (g) {
      return g && g.available === true && (g.id === 'flutterwave' || g.id === 'opay');
    });
    if (choices.length === 1) return Promise.resolve(choices[0].id);
    if (!choices.length) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(2,6,23,.78);display:flex;align-items:center;justify-content:center;padding:18px;';
      var panel = document.createElement('div');
      panel.style.cssText = 'width:min(100%,420px);background:#fff;color:#172033;border-radius:14px;padding:20px;box-shadow:0 24px 70px rgba(0,0,0,.35);font-family:Arial,sans-serif;';
      var title = document.createElement('div');
      title.textContent = 'Choose payment gateway';
      title.style.cssText = 'font-size:18px;font-weight:800;margin-bottom:6px;';
      var note = document.createElement('div');
      note.textContent = 'Select how you would like to complete this token purchase.';
      note.style.cssText = 'font-size:13px;color:#64748b;margin-bottom:16px;';
      panel.appendChild(title); panel.appendChild(note);
      choices.forEach(function (gateway) {
        var button = document.createElement('button');
        button.type = 'button';
        button.textContent = gateway.id === 'opay' ? 'Continue with OPay Checkout' : 'Continue with Flutterwave';
        button.style.cssText = 'display:block;width:100%;padding:12px 14px;margin:8px 0;border:1px solid #cbd5e1;border-radius:9px;background:#f8fafc;color:#172033;font-size:14px;font-weight:700;text-align:left;cursor:pointer;';
        button.addEventListener('click', function () { overlay.remove(); resolve(gateway.id); });
        panel.appendChild(button);
      });
      var cancel = document.createElement('button');
      cancel.type = 'button'; cancel.textContent = 'Cancel';
      cancel.style.cssText = 'display:block;margin:12px 0 0 auto;padding:8px 12px;border:0;background:transparent;color:#64748b;font-weight:700;cursor:pointer;';
      cancel.addEventListener('click', function () { overlay.remove(); resolve(null); });
      panel.appendChild(cancel); overlay.appendChild(panel);
      overlay.addEventListener('click', function (event) { if (event.target === overlay) { overlay.remove(); resolve(null); } });
      document.body.appendChild(overlay);
    });
  }

  async function startFlutterwaveTopup(config) {
    config = config || {};
    function gatewayRequest(path, body) {
      var headers = { 'Content-Type': 'application/json' };
      try {
        var token = localStorage.getItem('enejistats_token');
        if (token) headers.Authorization = 'Bearer ' + token;
      } catch (_) {}
      return fetch(path, { method: body ? 'POST' : 'GET', credentials: 'include', headers: headers,
        body: body ? JSON.stringify(body) : undefined }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (data) {
          if (!response.ok) throw new Error(data.detail || data.message || ('Payment request failed (HTTP ' + response.status + ').'));
          return data;
        });
      });
    }
    try {
      var gatewayData = await gatewayRequest('/api/payment/gateways');
      var selectedGateway = await chooseTopupGateway(gatewayData.gateways || []);
      if (!selectedGateway) return null;

      if (selectedGateway === 'opay') {
        var tokenCount = Number((config.body || {}).tokens || config.tokens || 0);
        if (!Number.isFinite(tokenCount) || tokenCount <= 0) throw new Error('A valid token package is required for OPay Checkout.');
        var opayBody = { paymentType: 'TOKEN_PURCHASE', tokens: tokenCount };
        if ((config.body || {}).level) opayBody.level = config.body.level;
        var opayIntent = await gatewayRequest('/api/payment/opay/intent', opayBody);
        var opayAmount = Number(opayIntent.amount);
        var expectedAmount = Number(config.amount || (config.body || {}).amount || 0);
        if (expectedAmount > 0 && Number.isFinite(opayAmount) && Math.abs(opayAmount - expectedAmount) > 0.01) {
          throw new Error('The displayed token package price does not match the server price. Refresh the dashboard and select the package again before paying.');
        }
        var cashierUrl = opayIntent.checkout_url || opayIntent.cashierUrl;
        if (!cashierUrl) throw new Error('OPay did not return a checkout URL.');
        global.location.assign(cashierUrl);
        return opayIntent;
      }

      if (typeof global.FlutterwaveCheckout !== 'function') {
        if (config.onWarning) config.onWarning('Flutterwave is still loading. Please try again in a moment.');
        return null;
      }
      var initiate = await config.apiCall(config.initiateUrl, {
        method: 'POST', body: JSON.stringify(config.body || {})
      });
      if (!initiate || !initiate.public_key) {
        if (config.onError) config.onError('Payment initialization failed');
        return null;
      }
      global.FlutterwaveCheckout({
        public_key: initiate.public_key,
        tx_ref: initiate.tx_ref,
        amount: Number(initiate.amount || config.amount || 0),
        currency: config.currency || 'NGN',
        payment_options: config.paymentOptions || 'card,mobilemoney,ussd,banktransfer',
        customer: config.customer || {},
        customizations: Object.assign({ title: 'EnejiStats Payment', description: config.description || 'Token purchase', logo: '/static/images/eneji-stats-branding.png' }, config.customizations || {}),
        callback: async function (data) {
          if (!data || data.status !== 'successful') return;
          try {
            var verified = await config.apiCall(config.verifyUrl, {
              method: 'POST', body: JSON.stringify({ transaction_id: data.transaction_id, tx_ref: data.tx_ref })
            });
            var credited = verified && (verified.tokens_credited || verified.tokens_added || verified.tokens || verified.balance_change);
            if (credited && config.onCredited) config.onCredited(credited, verified);
          } catch (error) { if (config.onVerifyError) config.onVerifyError(error); }
        },
        onclose: function () { if (config.onClose) config.onClose(); }
      });
      return initiate;
    } catch (error) {
      if (config.onError) config.onError(error);
      else if (config.onWarning) config.onWarning(error && error.message ? error.message : 'Unable to start payment.');
      return null;
    }
  }

  global.ABUPaymentWizard = PaymentWizard;
  global.ABUPaymentWizard.startFlutterwaveTopup = startFlutterwaveTopup;
})(window);
