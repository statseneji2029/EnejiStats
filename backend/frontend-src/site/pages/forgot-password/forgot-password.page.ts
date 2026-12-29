// @ts-nocheck
/**
 * EnejiStats — Reset password page.
 *
 * Moved from the inline script of templates/forgot-password.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './forgot-password.css';

  (function () {
    'use strict';

    const { h, render, Fragment } = preact;
    const { useState, useEffect, useRef, useCallback, useReducer } = preactHooks;
    const html = htm.bind(h);

    /* ═══════════════════════════════════════════════════
       API LAYER
       Compatible with both current and future FastAPI endpoints.
       Current:  POST /api/auth/reset-password-otp { email, otp, new_password }
       Future:   POST /api/auth/forgot-password    { email }          → 204
                 POST /api/auth/verify-reset-code  { email, otp }     → { reset_token }
                 POST /api/auth/reset-password     { reset_token, new_password }
                 POST /api/auth/resend-reset-code  { email }          → 204
    ═══════════════════════════════════════════════════ */
    const API_BASE = '/api/auth';

    async function apiFetch(path, body, signal) {
      const res = await fetch(API_BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });

      let data = {};
      try { data = await res.json(); } catch (_) {}

      if (!res.ok) {
        const msg = data.detail
          || data.message
          || data.error
          || 'An unexpected error occurred. Please try again.';
        const err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
        err.status = res.status;
        throw err;
      }
      return data;
    }

    const api = {
      sendCode:   (email, signal)                        => apiFetch('/forgot-password',   { email },                       signal),
      verifyOtp:  (email, otp, signal)                   => apiFetch('/verify-reset-code',  { email, otp },                  signal),
      resetPw:    (email, otp, newPw, signal)            => apiFetch('/reset-password-otp', { email, otp, new_password: newPw }, signal),
      resetPwToken:(token, newPw, signal)                => apiFetch('/reset-password',     { reset_token: token, new_password: newPw }, signal),
      resendCode: (email, signal)                        => apiFetch('/resend-reset-code',  { email },                       signal),
    };

    /* ═══════════════════════════════════════════════════
       HELPERS
    ═══════════════════════════════════════════════════ */
    function maskEmail(email) {
      const [local, domain] = email.split('@');
      if (!domain) return email;
      const visible = local.slice(0, Math.min(3, local.length));
      return visible + '•••@' + domain;
    }

    function validateEmail(val) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val.trim());
    }

    function formatTimer(seconds) {
      const m = String(Math.floor(seconds / 60)).padStart(2, '0');
      const s = String(seconds % 60).padStart(2, '0');
      return m + ':' + s;
    }

    function sanitizePassword(val) { return val; }

    function getPasswordStrength(pw, email) {
      if (!pw) return { score: 0, label: '', color: 'transparent', pct: 0 };
      let score = 0;
      if (pw.length >= 10)            score++;
      if (/[A-Z]/.test(pw))           score++;
      if (/[a-z]/.test(pw))           score++;
      if (/[0-9]/.test(pw))           score++;
      if (/[^A-Za-z0-9]/.test(pw))   score++;
      const tiers = [
        { label: '',           color: 'transparent', pct: 0   },
        { label: 'Weak',       color: '#ef4444',     pct: 20  },
        { label: 'Fair',       color: '#f59e0b',     pct: 40  },
        { label: 'Good',       color: '#3b82f6',     pct: 65  },
        { label: 'Strong',     color: '#22c55e',     pct: 85  },
        { label: 'Very Strong',color: '#16a34a',     pct: 100 },
      ];
      return { score, ...tiers[score] };
    }

    function getRequirements(pw, email) {
      const e = (email || '').toLowerCase().split('@')[0];
      return [
        { key: 'len',     label: '10+ characters',     met: pw.length >= 10 },
        { key: 'upper',   label: 'Uppercase letter',   met: /[A-Z]/.test(pw) },
        { key: 'lower',   label: 'Lowercase letter',   met: /[a-z]/.test(pw) },
        { key: 'number',  label: 'Number',              met: /[0-9]/.test(pw) },
        { key: 'special', label: 'Special character',  met: /[^A-Za-z0-9]/.test(pw) },
        { key: 'noEmail', label: 'No email in password', met: !e || !pw.toLowerCase().includes(e) },
      ];
    }

    function validatePassword(pw, confirmPw, email) {
      const errs = [];
      if (pw.trim() !== pw)       errs.push('Password cannot start or end with spaces.');
      if (pw.length < 10)         errs.push('Password must be at least 10 characters.');
      if (!/[A-Z]/.test(pw))      errs.push('Must include an uppercase letter.');
      if (!/[a-z]/.test(pw))      errs.push('Must include a lowercase letter.');
      if (!/[0-9]/.test(pw))      errs.push('Must include a number.');
      if (!/[^A-Za-z0-9]/.test(pw)) errs.push('Must include a special character.');
      const localPart = (email || '').split('@')[0].toLowerCase();
      if (localPart && pw.toLowerCase().includes(localPart))
        errs.push('Password cannot contain your email address.');
      if (pw !== confirmPw)       errs.push('Passwords do not match.');
      return errs;
    }

    /* ═══════════════════════════════════════════════════
       SITE HEADER
    ═══════════════════════════════════════════════════ */
    function SiteHeader() {
      return html`
        <header class="site-header" role="banner">
          <a href="/" aria-label="EnejiStats — Home"><img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img eneji-logo-standalone"/></a>
          <p class="header-tagline">Africa’s Football Intelligence Platform</p>
          <nav class="header-nav" aria-label="Site navigation">
            <a href="/">Home</a>
            <a href="/login">Login</a>
            <a href="/register" class="nav-cta">Register</a>
          </nav>
        </header>
      `;
    }

    /* ═══════════════════════════════════════════════════
       SITE FOOTER
    ═══════════════════════════════════════════════════ */
    function SiteFooter() {
      return html`
        <footer class="site-footer" role="contentinfo">
          © 2026 Enejistats — Africa’s Football Intelligence Platform
            •  
          <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a>
        </footer>
      `;
    }

    /* ═══════════════════════════════════════════════════
       STEP INDICATOR
    ═══════════════════════════════════════════════════ */
    function StepIndicator({ current }) {
      const steps = [1, 2, 3];
      return html`
        <div class="steps" role="list" aria-label="Progress steps">
          ${steps.map((n, i) => {
            const isDone   = current === 'success' || n < current;
            const isActive = n === current;
            const dotClass = isDone ? 'step-dot done' : isActive ? 'step-dot active' : 'step-dot';
            const lineClass = (i < steps.length - 1)
              ? ('step-line' + (isDone || (i === 0 && current >= 2) ? ' done' : ''))
              : null;
            return html`
              <div
                key=${n}
                class=${dotClass}
                role="listitem"
                aria-label=${'Step ' + n + (isDone ? ' — completed' : isActive ? ' — current' : '')}
                aria-current=${isActive ? 'step' : undefined}
              >
                ${isDone
                  ? html`<i class="fas fa-check" aria-hidden="true" style="font-size:.6rem"></i>`
                  : n}
              </div>
              ${i < steps.length - 1 && html`<div class=${lineClass || 'step-line'} aria-hidden="true"></div>`}
            `;
          })}
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       ALERT BOX
    ═══════════════════════════════════════════════════ */
    const ICONS = {
      error:   'fa-exclamation-triangle',
      success: 'fa-check-circle',
      info:    'fa-info-circle',
    };

    function AlertBox({ type, message }) {
      if (!message) return null;
      return html`
        <div
          class=${'alert alert-' + type}
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
        >
          <i class=${'fas ' + (ICONS[type] || ICONS.info)} aria-hidden="true"></i>
          <span>${message}</span>
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       STEP 1 — EMAIL
    ═══════════════════════════════════════════════════ */
    function Step1({ onSuccess }) {
      const [email, setEmail]     = useState('');
      const [loading, setLoading] = useState(false);
      const [alert, setAlert]     = useState(null);
      const abortRef              = useRef(null);
      const inputRef              = useRef(null);

      useEffect(() => {
        inputRef.current && inputRef.current.focus();
        return () => abortRef.current && abortRef.current.abort();
      }, []);

      async function handleSubmit(e) {
        e.preventDefault();
        setAlert(null);
        const trimmed = email.trim();

        if (!trimmed) {
          setAlert({ type: 'error', msg: 'Please enter your email address.' });
          inputRef.current && inputRef.current.focus();
          return;
        }
        if (!validateEmail(trimmed)) {
          setAlert({ type: 'error', msg: 'Please enter a valid email address.' });
          inputRef.current && inputRef.current.focus();
          return;
        }

        if (abortRef.current) abortRef.current.abort();
        abortRef.current = new AbortController();
        setLoading(true);

        try {
          await api.sendCode(trimmed, abortRef.current.signal);
        } catch (err) {
          if (err.name === 'AbortError') return;
          // Do NOT reveal whether the email exists — always show the neutral message
        }

        // Always show neutral message regardless of whether account exists
        setAlert(null);
        setLoading(false);
        onSuccess(trimmed);
      }

      return html`
        <div class="step-enter">
          <div class="card-icon" aria-hidden="true">
            <i class="fas fa-lock"></i>
          </div>
          <h1>Forgot Password?</h1>
          <p class="sub">
            Enter the email address linked to your Enejistats account.
            We’ll send a 6-digit reset code to your inbox.
          </p>

          ${alert && html`<${AlertBox} type=${alert.type} message=${alert.msg} />`}

          <form onSubmit=${handleSubmit} novalidate aria-label="Request password reset">
            <div class="field">
              <label for="email-input">Email Address</label>
              <input
                ref=${inputRef}
                type="email"
                id="email-input"
                name="email"
                class="input-base"
                placeholder="you@example.com"
                autocomplete="email"
                required
                aria-required="true"
                aria-describedby="email-hint"
                aria-invalid=${alert?.type === 'error' ? 'true' : 'false'}
                value=${email}
                onInput=${e => setEmail(e.target.value)}
                disabled=${loading}
              />
              <p id="email-hint" style="display:none">Enter the email linked to your account</p>
            </div>

            <button
              type="submit"
              class="btn btn-gold btn-ripple"
              disabled=${loading}
              aria-busy=${String(loading)}
            >
              ${loading
                ? html`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Sending…`
                : html`<i class="fas fa-paper-plane" aria-hidden="true"></i> Send Reset Code`}
            </button>
          </form>

          <div class="bottom-nav" aria-label="Navigation links">
            <a href="/login"><i class="fas fa-arrow-left" aria-hidden="true"></i> Back to Login</a>
            <span class="sep" aria-hidden="true">•</span>
            <a href="/register">Create Account</a>
            <span class="sep" aria-hidden="true">•</span>
            <a href="/">Return Home</a>
          </div>
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       OTP INPUT — 6 separate boxes
    ═══════════════════════════════════════════════════ */
    function OtpInput({ onComplete, disabled, hasError }) {
      const [digits, setDigits] = useState(['','','','','','']);
      const inputsRef = useRef([]);
      const LEN = 6;

      useEffect(() => {
        inputsRef.current[0] && inputsRef.current[0].focus();
      }, []);

      function focusIndex(i) {
        const el = inputsRef.current[Math.max(0, Math.min(i, LEN - 1))];
        el && el.focus();
      }

      function updateDigits(newDigits) {
        setDigits(newDigits);
        const val = newDigits.join('');
        if (val.length === LEN) onComplete(val);
      }

      function handleKeyDown(i, e) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          const nd = [...digits];
          if (nd[i]) {
            nd[i] = '';
            updateDigits(nd);
          } else if (i > 0) {
            nd[i - 1] = '';
            updateDigits(nd);
            focusIndex(i - 1);
          }
        } else if (e.key === 'ArrowLeft' && i > 0) {
          e.preventDefault();
          focusIndex(i - 1);
        } else if (e.key === 'ArrowRight' && i < LEN - 1) {
          e.preventDefault();
          focusIndex(i + 1);
        } else if (e.key === 'Delete') {
          e.preventDefault();
          const nd = [...digits];
          nd[i] = '';
          updateDigits(nd);
        }
      }

      function handleInput(i, e) {
        const raw = e.target.value.replace(/\D/g, '');
        if (!raw) return;

        if (raw.length > 1) {
          // Paste or multi-character input
          const chars = raw.slice(0, LEN).split('');
          const nd = [...digits];
          chars.forEach((c, ci) => { if (i + ci < LEN) nd[i + ci] = c; });
          updateDigits(nd);
          const nextFocus = Math.min(i + chars.length, LEN - 1);
          focusIndex(nextFocus);
          return;
        }

        const nd = [...digits];
        nd[i] = raw[0];
        updateDigits(nd);
        if (i < LEN - 1) focusIndex(i + 1);
      }

      function handlePaste(e) {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text');
        const nums  = text.replace(/\D/g, '').slice(0, LEN);
        if (!nums) return;
        const nd = ['','','','','',''];
        nums.split('').forEach((c, i) => { nd[i] = c; });
        updateDigits(nd);
        focusIndex(Math.min(nums.length, LEN - 1));
      }

      function handleFocus(i, e) {
        e.target.select();
      }

      return html`
        <div
          class="otp-grid"
          role="group"
          aria-label="6-digit verification code"
        >
          ${digits.map((d, i) => html`
            <input
              key=${i}
              ref=${el => (inputsRef.current[i] = el)}
              type="text"
              inputmode="numeric"
              maxlength="6"
              class=${'otp-box' + (d ? ' filled' : '') + (hasError ? ' [aria-invalid=true]' : '')}
              aria-label=${'Digit ' + (i + 1) + ' of 6'}
              aria-invalid=${hasError ? 'true' : 'false'}
              value=${d}
              autocomplete=${i === 0 ? 'one-time-code' : 'off'}
              disabled=${disabled}
              onKeyDown=${e => handleKeyDown(i, e)}
              onInput=${e => handleInput(i, e)}
              onPaste=${handlePaste}
              onFocus=${e => handleFocus(i, e)}
            />
          `)}
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       STEP 2 — OTP
    ═══════════════════════════════════════════════════ */
    const OTP_EXPIRY_SECS = 600;  // 10 minutes
    const RESEND_COOLDOWN = 60;

    function Step2({ email, onSuccess, onBack }) {
      const [otp, setOtp]               = useState('');
      const [loading, setLoading]       = useState(false);
      const [alert, setAlert]           = useState(null);
      const [otpError, setOtpError]     = useState(false);
      const [expiry, setExpiry]         = useState(OTP_EXPIRY_SECS);
      const [resendLeft, setResendLeft] = useState(RESEND_COOLDOWN);
      const [canResend, setCanResend]   = useState(false);
      const [resending, setResending]   = useState(false);
      const abortRef                    = useRef(null);
      const expiryRef                   = useRef(null);
      const resendRef                   = useRef(null);

      function startExpiry() {
        clearInterval(expiryRef.current);
        setExpiry(OTP_EXPIRY_SECS);
        expiryRef.current = setInterval(() => {
          setExpiry(prev => {
            if (prev <= 1) { clearInterval(expiryRef.current); return 0; }
            return prev - 1;
          });
        }, 1000);
      }

      function startResendTimer() {
        clearInterval(resendRef.current);
        setResendLeft(RESEND_COOLDOWN);
        setCanResend(false);
        resendRef.current = setInterval(() => {
          setResendLeft(prev => {
            if (prev <= 1) {
              clearInterval(resendRef.current);
              setCanResend(true);
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      }

      useEffect(() => {
        startExpiry();
        startResendTimer();
        return () => {
          clearInterval(expiryRef.current);
          clearInterval(resendRef.current);
          abortRef.current && abortRef.current.abort();
        };
      }, []);

      function handleComplete(val) {
        setOtp(val);
        setOtpError(false);
      }

      async function handleSubmit(e) {
        e.preventDefault();
        setAlert(null);
        if (otp.length < 6) {
          setOtpError(true);
          setAlert({ type: 'error', msg: 'Please enter all 6 digits of the reset code.' });
          return;
        }
        if (expiry === 0) {
          setAlert({ type: 'error', msg: 'Your code has expired. Please request a new one.' });
          return;
        }

        if (abortRef.current) abortRef.current.abort();
        abortRef.current = new AbortController();
        setLoading(true);

        try {
          // Try the newer verify-reset-code endpoint first; fall back gracefully
          let token = null;
          try {
            const data = await api.verifyOtp(email, otp, abortRef.current.signal);
            token = data.reset_token || null;
          } catch (err) {
            if (err.name === 'AbortError') return;
            // If 404 (endpoint doesn't exist yet), proceed without token (step-3 will validate)
            if (err.status !== 404) {
              throw err;
            }
          }
          setLoading(false);
          onSuccess(otp, token);
        } catch (err) {
          if (err.name === 'AbortError') return;
          setLoading(false);
          setOtpError(true);
          if (err.status === 429) {
            setAlert({ type: 'error', msg: 'Too many attempts. Please wait before trying again.' });
          } else {
            setAlert({ type: 'error', msg: 'Invalid or expired code. Please check and try again.' });
          }
        }
      }

      async function handleResend() {
        if (!canResend || resending) return;
        setAlert(null);
        setResending(true);

        if (abortRef.current) abortRef.current.abort();
        abortRef.current = new AbortController();

        try {
          await api.resendCode(email, abortRef.current.signal);
        } catch (err) {
          if (err.name === 'AbortError') return;
          // Still show the neutral message
        }

        setResending(false);
        setOtp('');
        setOtpError(false);
        startExpiry();
        startResendTimer();
        setAlert({ type: 'info', msg: 'A new code has been sent if the account exists.' });
      }

      const isUrgent = expiry > 0 && expiry <= 60;

      return html`
        <div class="step-enter">
          <button
            type="button"
            class="btn-ghost-back"
            onClick=${onBack}
            aria-label="Change email address"
          >
            <i class="fas fa-arrow-left" aria-hidden="true"></i> Change email
          </button>

          <div class="card-icon" aria-hidden="true">
            <i class="fas fa-envelope-open-text"></i>
          </div>
          <h1>Enter Reset Code</h1>
          <p class="sub">
            A 6-digit code was sent to<br/>
            <span class="masked-email">${maskEmail(email)}</span>
          </p>

          ${alert && html`<${AlertBox} type=${alert.type} message=${alert.msg} />`}

          <div class="otp-countdown-wrap" aria-live="polite" aria-atomic="true">
            <p class="otp-countdown-label">Code expires in</p>
            <div
              class=${'otp-countdown-timer' + (isUrgent ? ' urgent' : '')}
              aria-label=${'Code expires in ' + formatTimer(expiry)}
            >
              ${expiry === 0 ? 'Expired' : formatTimer(expiry)}
            </div>
          </div>

          <form onSubmit=${handleSubmit} novalidate aria-label="Enter verification code">
            <div class="field">
              <label>6-Digit Code</label>
              <${OtpInput}
                onComplete=${handleComplete}
                disabled=${loading || expiry === 0}
                hasError=${otpError}
              />
            </div>

            <button
              type="submit"
              class="btn btn-gold btn-ripple"
              disabled=${loading || otp.length < 6 || expiry === 0}
              aria-busy=${String(loading)}
            >
              ${loading
                ? html`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Verifying…`
                : html`<i class="fas fa-check-circle" aria-hidden="true"></i> Verify Code`}
            </button>
          </form>

          <div class="resend-row" aria-live="polite">
            ${canResend
              ? html`
                  Didn’t receive it?${' '}
                  <button
                    type="button"
                    class="resend-btn-inline"
                    onClick=${handleResend}
                    disabled=${resending}
                    aria-busy=${String(resending)}
                  >
                    ${resending
                      ? html`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Resending…`
                      : 'Resend code'}
                  </button>
                `
              : html`
                  Resend available in <strong style="color:var(--gold)">${resendLeft}s</strong>
                `}
          </div>

          <div class="bottom-nav" aria-label="Navigation links">
            <a href="/login"><i class="fas fa-arrow-left" aria-hidden="true"></i> Back to Login</a>
            <span class="sep" aria-hidden="true">•</span>
            <a href="/register">Create Account</a>
            <span class="sep" aria-hidden="true">•</span>
            <a href="/">Return Home</a>
          </div>
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       STEP 3 — PASSWORD
    ═══════════════════════════════════════════════════ */
    function Step3({ email, otp, resetToken, onSuccess }) {
      const [newPw,     setNewPw]     = useState('');
      const [confirmPw, setConfirmPw] = useState('');
      const [showNew,   setShowNew]   = useState(false);
      const [showConf,  setShowConf]  = useState(false);
      const [capsOn,    setCapsOn]    = useState(false);
      const [loading,   setLoading]   = useState(false);
      const [alert,     setAlert]     = useState(null);
      const abortRef                  = useRef(null);
      const newPwRef                  = useRef(null);

      const strength = getPasswordStrength(newPw, email);
      const reqs     = getRequirements(newPw, email);

      useEffect(() => {
        newPwRef.current && newPwRef.current.focus();
        function handleCaps(e) { setCapsOn(e.getModifierState && e.getModifierState('CapsLock')); }
        window.addEventListener('keydown',  handleCaps);
        window.addEventListener('keyup',    handleCaps);
        return () => {
          window.removeEventListener('keydown',  handleCaps);
          window.removeEventListener('keyup',    handleCaps);
          abortRef.current && abortRef.current.abort();
        };
      }, []);

      async function handleSubmit(e) {
        e.preventDefault();
        setAlert(null);

        const errs = validatePassword(newPw, confirmPw, email);
        if (errs.length) {
          setAlert({ type: 'error', msg: errs[0] });
          return;
        }

        if (abortRef.current) abortRef.current.abort();
        abortRef.current = new AbortController();
        setLoading(true);

        try {
          if (resetToken) {
            await api.resetPwToken(resetToken, newPw, abortRef.current.signal);
          } else {
            await api.resetPw(email, otp, newPw, abortRef.current.signal);
          }
          setLoading(false);
          onSuccess();
        } catch (err) {
          if (err.name === 'AbortError') return;
          setLoading(false);
          const msg = err.message || 'Could not reset password. Please try again.';
          setAlert({ type: 'error', msg });
        }
      }

      const allMet = reqs.every(r => r.met) && confirmPw && newPw === confirmPw;

      return html`
        <div class="step-enter">
          <div
            class="card-icon"
            style="background:rgba(34,197,94,.1);border-color:rgba(34,197,94,.3)"
            aria-hidden="true"
          >
            <i class="fas fa-key" style="color:var(--success)"></i>
          </div>
          <h1>Set New Password</h1>
          <p class="sub">Choose a strong, unique password for your account.</p>

          ${alert && html`<${AlertBox} type=${alert.type} message=${alert.msg} />`}

          <form onSubmit=${handleSubmit} novalidate aria-label="Set new password">

            <div class="field">
              <label for="new-pw">New Password</label>
              <div class="pw-wrap">
                <input
                  ref=${newPwRef}
                  type=${showNew ? 'text' : 'password'}
                  id="new-pw"
                  class="input-base"
                  placeholder="At least 10 characters"
                  autocomplete="new-password"
                  required
                  aria-required="true"
                  aria-describedby="pw-strength-desc pw-reqs"
                  value=${newPw}
                  onInput=${e => setNewPw(e.target.value)}
                  disabled=${loading}
                />
                <button
                  type="button"
                  class="pw-toggle"
                  onClick=${() => setShowNew(v => !v)}
                  aria-label=${showNew ? 'Hide password' : 'Show password'}
                  aria-pressed=${String(showNew)}
                >
                  <i class=${'fas ' + (showNew ? 'fa-eye-slash' : 'fa-eye')} aria-hidden="true"></i>
                </button>
              </div>

              ${newPw && html`
                <div class="strength-bar" role="progressbar" aria-valuenow=${strength.pct} aria-valuemin="0" aria-valuemax="100" aria-label="Password strength">
                  <div class="strength-fill" style=${'width:' + strength.pct + '%;background:' + strength.color}></div>
                </div>
                <div class="strength-row">
                  <span class="strength-label" id="pw-strength-desc" style=${'color:' + strength.color}>
                    ${strength.label}
                  </span>
                  ${capsOn && html`
                    <span class="caps-warning" aria-live="polite">
                      <i class="fas fa-exclamation-triangle" aria-hidden="true"></i> Caps Lock on
                    </span>
                  `}
                </div>
              `}
            </div>

            ${newPw && html`
              <div class="pw-requirements" id="pw-reqs" aria-label="Password requirements">
                ${reqs.map(r => html`
                  <div key=${r.key} class=${'req-item' + (r.met ? ' met' : '')} aria-label=${r.label + (r.met ? ', met' : ', not met')}>
                    <i class=${'fas ' + (r.met ? 'fa-check-circle' : 'fa-circle')} aria-hidden="true"></i>
                    ${r.label}
                  </div>
                `)}
              </div>
            `}

            <div class="field" style="margin-top:16px">
              <label for="confirm-pw">Confirm Password</label>
              <div class="pw-wrap">
                <input
                  type=${showConf ? 'text' : 'password'}
                  id="confirm-pw"
                  class="input-base"
                  placeholder="Repeat your new password"
                  autocomplete="new-password"
                  required
                  aria-required="true"
                  aria-invalid=${confirmPw && confirmPw !== newPw ? 'true' : 'false'}
                  aria-describedby="confirm-pw-hint"
                  value=${confirmPw}
                  onInput=${e => setConfirmPw(e.target.value)}
                  disabled=${loading}
                />
                <button
                  type="button"
                  class="pw-toggle"
                  onClick=${() => setShowConf(v => !v)}
                  aria-label=${showConf ? 'Hide confirm password' : 'Show confirm password'}
                  aria-pressed=${String(showConf)}
                >
                  <i class=${'fas ' + (showConf ? 'fa-eye-slash' : 'fa-eye')} aria-hidden="true"></i>
                </button>
              </div>
              ${confirmPw && confirmPw !== newPw && html`
                <p id="confirm-pw-hint" style="font-size:.75rem;color:var(--danger);margin-top:5px" role="alert">
                  <i class="fas fa-times-circle" aria-hidden="true"></i> Passwords do not match
                </p>
              `}
              ${confirmPw && confirmPw === newPw && newPw && html`
                <p id="confirm-pw-hint" style="font-size:.75rem;color:var(--success);margin-top:5px">
                  <i class="fas fa-check-circle" aria-hidden="true"></i> Passwords match
                </p>
              `}
            </div>

            <button
              type="submit"
              class="btn btn-gold btn-ripple"
              disabled=${loading || !allMet}
              aria-busy=${String(loading)}
            >
              ${loading
                ? html`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Resetting…`
                : html`<i class="fas fa-lock" aria-hidden="true"></i> Reset Password`}
            </button>
          </form>

          <div class="bottom-nav" aria-label="Navigation links">
            <a href="/login"><i class="fas fa-arrow-left" aria-hidden="true"></i> Back to Login</a>
            <span class="sep" aria-hidden="true">•</span>
            <a href="/register">Create Account</a>
            <span class="sep" aria-hidden="true">•</span>
            <a href="/">Return Home</a>
          </div>
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       SUCCESS SCREEN
    ═══════════════════════════════════════════════════ */
    function StepSuccess() {
      return html`
        <div class="step-enter" style="text-align:center">
          <div
            class="success-check-wrap"
            role="img"
            aria-label="Success"
          >
            <i class="fas fa-check" aria-hidden="true"></i>
          </div>
          <h1>Password Changed</h1>
          <p class="sub" style="margin-bottom:16px">
            Your password has been updated securely.<br/>
            All active sessions may require signing in again.
          </p>

          <div class="success-badges" role="list">
            <span class="badge" role="listitem">
              <i class="fas fa-shield-alt" aria-hidden="true"></i>  Secure
            </span>
            <span class="badge" role="listitem">
              <i class="fas fa-check-circle" aria-hidden="true"></i>  Verified
            </span>
          </div>

          <div class="divider" aria-hidden="true"></div>

          <div class="success-btn-group">
            <a href="/login" class="btn btn-gold btn-ripple" style="text-decoration:none">
              <i class="fas fa-sign-in-alt" aria-hidden="true"></i> Sign In
            </a>
            <a href="/" class="btn btn-outline" style="text-decoration:none">
              <i class="fas fa-home" aria-hidden="true"></i> Return Home
            </a>
          </div>
        </div>
      `;
    }

    /* ═══════════════════════════════════════════════════
       ROOT APP
    ═══════════════════════════════════════════════════ */
    function App() {
      const [step,       setStep]       = useState(1);
      const [email,      setEmail]      = useState('');
      const [otp,        setOtp]        = useState('');
      const [resetToken, setResetToken] = useState(null);

      function handleEmail(resolvedEmail) {
        setEmail(resolvedEmail);
        setStep(2);
      }

      function handleOtp(resolvedOtp, token) {
        setOtp(resolvedOtp);
        setResetToken(token || null);
        setStep(3);
      }

      function handleSuccess() {
        setStep('success');
      }

      return html`
        <${Fragment}>
          <${SiteHeader} />

          <main class="page-center" id="main-content">
            <div class="card" role="main" aria-label="Password reset">

              ${step !== 'success' && html`<${StepIndicator} current=${step} />`}

              ${step === 1 && html`
                <${Step1} onSuccess=${handleEmail} />
              `}
              ${step === 2 && html`
                <${Step2}
                  email=${email}
                  onSuccess=${handleOtp}
                  onBack=${() => setStep(1)}
                />
              `}
              ${step === 3 && html`
                <${Step3}
                  email=${email}
                  otp=${otp}
                  resetToken=${resetToken}
                  onSuccess=${handleSuccess}
                />
              `}
              ${step === 'success' && html`<${StepSuccess} />`}

            </div>
          </main>

          <${SiteFooter} />
        </${Fragment}>
      `;
    }

    render(html`<${App} />`, document.getElementById('app'));
  })();
