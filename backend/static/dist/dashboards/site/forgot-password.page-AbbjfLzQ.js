import{h as ie,p as oe,a as le}from"./htm.module-ColuG08O.js";(function(){const{h:B,render:Z,Fragment:F}=oe,{useState:p,useEffect:D,useRef:E}=le,r=ie.bind(B),V="/api/auth";async function A(e,a,t){const s=await fetch(V+e,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(a),signal:t});let n={};try{n=await s.json()}catch{}if(!s.ok){const d=n.detail||n.message||n.error||"An unexpected error occurred. Please try again.",i=new Error(typeof d=="string"?d:JSON.stringify(d));throw i.status=s.status,i}return n}const R={sendCode:(e,a)=>A("/forgot-password",{email:e},a),verifyOtp:(e,a,t)=>A("/verify-reset-code",{email:e,otp:a},t),resetPw:(e,a,t,s)=>A("/reset-password-otp",{email:e,otp:a,new_password:t},s),resetPwToken:(e,a,t)=>A("/reset-password",{reset_token:e,new_password:a},t),resendCode:(e,a)=>A("/resend-reset-code",{email:e},a)};function W(e){const[a,t]=e.split("@");return t?a.slice(0,Math.min(3,a.length))+"•••@"+t:e}function Y(e){return/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim())}function H(e){const a=String(Math.floor(e/60)).padStart(2,"0"),t=String(e%60).padStart(2,"0");return a+":"+t}function J(e,a){if(!e)return{score:0,label:"",color:"transparent",pct:0};let t=0;return e.length>=10&&t++,/[A-Z]/.test(e)&&t++,/[a-z]/.test(e)&&t++,/[0-9]/.test(e)&&t++,/[^A-Za-z0-9]/.test(e)&&t++,{score:t,...[{label:"",color:"transparent",pct:0},{label:"Weak",color:"#ef4444",pct:20},{label:"Fair",color:"#f59e0b",pct:40},{label:"Good",color:"#3b82f6",pct:65},{label:"Strong",color:"#22c55e",pct:85},{label:"Very Strong",color:"#16a34a",pct:100}][t]}}function K(e,a){const t=(a||"").toLowerCase().split("@")[0];return[{key:"len",label:"10+ characters",met:e.length>=10},{key:"upper",label:"Uppercase letter",met:/[A-Z]/.test(e)},{key:"lower",label:"Lowercase letter",met:/[a-z]/.test(e)},{key:"number",label:"Number",met:/[0-9]/.test(e)},{key:"special",label:"Special character",met:/[^A-Za-z0-9]/.test(e)},{key:"noEmail",label:"No email in password",met:!t||!e.toLowerCase().includes(t)}]}function U(e,a,t){const s=[];e.trim()!==e&&s.push("Password cannot start or end with spaces."),e.length<10&&s.push("Password must be at least 10 characters."),/[A-Z]/.test(e)||s.push("Must include an uppercase letter."),/[a-z]/.test(e)||s.push("Must include a lowercase letter."),/[0-9]/.test(e)||s.push("Must include a number."),/[^A-Za-z0-9]/.test(e)||s.push("Must include a special character.");const n=(t||"").split("@")[0].toLowerCase();return n&&e.toLowerCase().includes(n)&&s.push("Password cannot contain your email address."),e!==a&&s.push("Passwords do not match."),s}function G(){return r`
        <header class="site-header" role="banner">
          <a href="/" aria-label="EnejiStats — Home"><img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img eneji-logo-standalone"/></a>
          <p class="header-tagline">Africa’s Football Intelligence Platform</p>
          <nav class="header-nav" aria-label="Site navigation">
            <a href="/">Home</a>
            <a href="/login">Login</a>
            <a href="/register" class="nav-cta">Register</a>
          </nav>
        </header>
      `}function X(){return r`
        <footer class="site-footer" role="contentinfo">
          © 2026 Enejistats — Africa’s Football Intelligence Platform
            •  
          <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a>
        </footer>
      `}function Q({current:e}){const a=[1,2,3];return r`
        <div class="steps" role="list" aria-label="Progress steps">
          ${a.map((t,s)=>{const n=e==="success"||t<e,d=t===e,i=n?"step-dot done":d?"step-dot active":"step-dot",m=s<a.length-1?"step-line"+(n||s===0&&e>=2?" done":""):null;return r`
              <div
                key=${t}
                class=${i}
                role="listitem"
                aria-label=${"Step "+t+(n?" — completed":d?" — current":"")}
                aria-current=${d?"step":void 0}
              >
                ${n?r`<i class="fas fa-check" aria-hidden="true" style="font-size:.6rem"></i>`:t}
              </div>
              ${s<a.length-1&&r`<div class=${m||"step-line"} aria-hidden="true"></div>`}
            `})}
        </div>
      `}const T={error:"fa-exclamation-triangle",success:"fa-check-circle",info:"fa-info-circle"};function M({type:e,message:a}){return a?r`
        <div
          class=${"alert alert-"+e}
          role="alert"
          aria-live="assertive"
          aria-atomic="true"
        >
          <i class=${"fas "+(T[e]||T.info)} aria-hidden="true"></i>
          <span>${a}</span>
        </div>
      `:null}function ee({onSuccess:e}){const[a,t]=p(""),[s,n]=p(!1),[d,i]=p(null),m=E(null),u=E(null);D(()=>(u.current&&u.current.focus(),()=>m.current&&m.current.abort()),[]);async function P(g){g.preventDefault(),i(null);const h=a.trim();if(!h){i({type:"error",msg:"Please enter your email address."}),u.current&&u.current.focus();return}if(!Y(h)){i({type:"error",msg:"Please enter a valid email address."}),u.current&&u.current.focus();return}m.current&&m.current.abort(),m.current=new AbortController,n(!0);try{await R.sendCode(h,m.current.signal)}catch(S){if(S.name==="AbortError")return}i(null),n(!1),e(h)}return r`
        <div class="step-enter">
          <div class="card-icon" aria-hidden="true">
            <i class="fas fa-lock"></i>
          </div>
          <h1>Forgot Password?</h1>
          <p class="sub">
            Enter the email address linked to your Enejistats account.
            We’ll send a 6-digit reset code to your inbox.
          </p>

          ${d&&r`<${M} type=${d.type} message=${d.msg} />`}

          <form onSubmit=${P} novalidate aria-label="Request password reset">
            <div class="field">
              <label for="email-input">Email Address</label>
              <input
                ref=${u}
                type="email"
                id="email-input"
                name="email"
                class="input-base"
                placeholder="you@example.com"
                autocomplete="email"
                required
                aria-required="true"
                aria-describedby="email-hint"
                aria-invalid=${(d==null?void 0:d.type)==="error"?"true":"false"}
                value=${a}
                onInput=${g=>t(g.target.value)}
                disabled=${s}
              />
              <p id="email-hint" style="display:none">Enter the email linked to your account</p>
            </div>

            <button
              type="submit"
              class="btn btn-gold btn-ripple"
              disabled=${s}
              aria-busy=${String(s)}
            >
              ${s?r`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Sending…`:r`<i class="fas fa-paper-plane" aria-hidden="true"></i> Send Reset Code`}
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
      `}function te({onComplete:e,disabled:a,hasError:t}){const[s,n]=p(["","","","","",""]),d=E([]),i=6;D(()=>{d.current[0]&&d.current[0].focus()},[]);function m(l){const o=d.current[Math.max(0,Math.min(l,i-1))];o&&o.focus()}function u(l){n(l);const o=l.join("");o.length===i&&e(o)}function P(l,o){if(o.key==="Backspace"){o.preventDefault();const c=[...s];c[l]?(c[l]="",u(c)):l>0&&(c[l-1]="",u(c),m(l-1))}else if(o.key==="ArrowLeft"&&l>0)o.preventDefault(),m(l-1);else if(o.key==="ArrowRight"&&l<i-1)o.preventDefault(),m(l+1);else if(o.key==="Delete"){o.preventDefault();const c=[...s];c[l]="",u(c)}}function g(l,o){const c=o.target.value.replace(/\D/g,"");if(!c)return;if(c.length>1){const $=c.slice(0,i).split(""),v=[...s];$.forEach((y,C)=>{l+C<i&&(v[l+C]=y)}),u(v);const b=Math.min(l+$.length,i-1);m(b);return}const w=[...s];w[l]=c[0],u(w),l<i-1&&m(l+1)}function h(l){l.preventDefault();const c=(l.clipboardData||window.clipboardData).getData("text").replace(/\D/g,"").slice(0,i);if(!c)return;const w=["","","","","",""];c.split("").forEach(($,v)=>{w[v]=$}),u(w),m(Math.min(c.length,i-1))}function S(l,o){o.target.select()}return r`
        <div
          class="otp-grid"
          role="group"
          aria-label="6-digit verification code"
        >
          ${s.map((l,o)=>r`
            <input
              key=${o}
              ref=${c=>d.current[o]=c}
              type="text"
              inputmode="numeric"
              maxlength="6"
              class=${"otp-box"+(l?" filled":"")+(t?" [aria-invalid=true]":"")}
              aria-label=${"Digit "+(o+1)+" of 6"}
              aria-invalid=${t?"true":"false"}
              value=${l}
              autocomplete=${o===0?"one-time-code":"off"}
              disabled=${a}
              onKeyDown=${c=>P(o,c)}
              onInput=${c=>g(o,c)}
              onPaste=${h}
              onFocus=${c=>S(o,c)}
            />
          `)}
        </div>
      `}const z=600,_=60;function ae({email:e,onSuccess:a,onBack:t}){const[s,n]=p(""),[d,i]=p(!1),[m,u]=p(null),[P,g]=p(!1),[h,S]=p(z),[l,o]=p(_),[c,w]=p(!1),[$,v]=p(!1),b=E(null),y=E(null),C=E(null);function L(){clearInterval(y.current),S(z),y.current=setInterval(()=>{S(k=>k<=1?(clearInterval(y.current),0):k-1)},1e3)}function q(){clearInterval(C.current),o(_),w(!1),C.current=setInterval(()=>{o(k=>k<=1?(clearInterval(C.current),w(!0),0):k-1)},1e3)}D(()=>(L(),q(),()=>{clearInterval(y.current),clearInterval(C.current),b.current&&b.current.abort()}),[]);function f(k){n(k),g(!1)}async function x(k){if(k.preventDefault(),u(null),s.length<6){g(!0),u({type:"error",msg:"Please enter all 6 digits of the reset code."});return}if(h===0){u({type:"error",msg:"Your code has expired. Please request a new one."});return}b.current&&b.current.abort(),b.current=new AbortController,i(!0);try{let I=null;try{I=(await R.verifyOtp(e,s,b.current.signal)).reset_token||null}catch(N){if(N.name==="AbortError")return;if(N.status!==404)throw N}i(!1),a(s,I)}catch(I){if(I.name==="AbortError")return;i(!1),g(!0),I.status===429?u({type:"error",msg:"Too many attempts. Please wait before trying again."}):u({type:"error",msg:"Invalid or expired code. Please check and try again."})}}async function O(){if(!(!c||$)){u(null),v(!0),b.current&&b.current.abort(),b.current=new AbortController;try{await R.resendCode(e,b.current.signal)}catch(k){if(k.name==="AbortError")return}v(!1),n(""),g(!1),L(),q(),u({type:"info",msg:"A new code has been sent if the account exists."})}}const j=h>0&&h<=60;return r`
        <div class="step-enter">
          <button
            type="button"
            class="btn-ghost-back"
            onClick=${t}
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
            <span class="masked-email">${W(e)}</span>
          </p>

          ${m&&r`<${M} type=${m.type} message=${m.msg} />`}

          <div class="otp-countdown-wrap" aria-live="polite" aria-atomic="true">
            <p class="otp-countdown-label">Code expires in</p>
            <div
              class=${"otp-countdown-timer"+(j?" urgent":"")}
              aria-label=${"Code expires in "+H(h)}
            >
              ${h===0?"Expired":H(h)}
            </div>
          </div>

          <form onSubmit=${x} novalidate aria-label="Enter verification code">
            <div class="field">
              <label>6-Digit Code</label>
              <${te}
                onComplete=${f}
                disabled=${d||h===0}
                hasError=${P}
              />
            </div>

            <button
              type="submit"
              class="btn btn-gold btn-ripple"
              disabled=${d||s.length<6||h===0}
              aria-busy=${String(d)}
            >
              ${d?r`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Verifying…`:r`<i class="fas fa-check-circle" aria-hidden="true"></i> Verify Code`}
            </button>
          </form>

          <div class="resend-row" aria-live="polite">
            ${c?r`
                  Didn’t receive it?${" "}
                  <button
                    type="button"
                    class="resend-btn-inline"
                    onClick=${O}
                    disabled=${$}
                    aria-busy=${String($)}
                  >
                    ${$?r`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Resending…`:"Resend code"}
                  </button>
                `:r`
                  Resend available in <strong style="color:var(--gold)">${l}s</strong>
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
      `}function se({email:e,otp:a,resetToken:t,onSuccess:s}){const[n,d]=p(""),[i,m]=p(""),[u,P]=p(!1),[g,h]=p(!1),[S,l]=p(!1),[o,c]=p(!1),[w,$]=p(null),v=E(null),b=E(null),y=J(n),C=K(n,e);D(()=>{b.current&&b.current.focus();function f(x){l(x.getModifierState&&x.getModifierState("CapsLock"))}return window.addEventListener("keydown",f),window.addEventListener("keyup",f),()=>{window.removeEventListener("keydown",f),window.removeEventListener("keyup",f),v.current&&v.current.abort()}},[]);async function L(f){f.preventDefault(),$(null);const x=U(n,i,e);if(x.length){$({type:"error",msg:x[0]});return}v.current&&v.current.abort(),v.current=new AbortController,c(!0);try{t?await R.resetPwToken(t,n,v.current.signal):await R.resetPw(e,a,n,v.current.signal),c(!1),s()}catch(O){if(O.name==="AbortError")return;c(!1);const j=O.message||"Could not reset password. Please try again.";$({type:"error",msg:j})}}const q=C.every(f=>f.met)&&i&&n===i;return r`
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

          ${w&&r`<${M} type=${w.type} message=${w.msg} />`}

          <form onSubmit=${L} novalidate aria-label="Set new password">

            <div class="field">
              <label for="new-pw">New Password</label>
              <div class="pw-wrap">
                <input
                  ref=${b}
                  type=${u?"text":"password"}
                  id="new-pw"
                  class="input-base"
                  placeholder="At least 10 characters"
                  autocomplete="new-password"
                  required
                  aria-required="true"
                  aria-describedby="pw-strength-desc pw-reqs"
                  value=${n}
                  onInput=${f=>d(f.target.value)}
                  disabled=${o}
                />
                <button
                  type="button"
                  class="pw-toggle"
                  onClick=${()=>P(f=>!f)}
                  aria-label=${u?"Hide password":"Show password"}
                  aria-pressed=${String(u)}
                >
                  <i class=${"fas "+(u?"fa-eye-slash":"fa-eye")} aria-hidden="true"></i>
                </button>
              </div>

              ${n&&r`
                <div class="strength-bar" role="progressbar" aria-valuenow=${y.pct} aria-valuemin="0" aria-valuemax="100" aria-label="Password strength">
                  <div class="strength-fill" style=${"width:"+y.pct+"%;background:"+y.color}></div>
                </div>
                <div class="strength-row">
                  <span class="strength-label" id="pw-strength-desc" style=${"color:"+y.color}>
                    ${y.label}
                  </span>
                  ${S&&r`
                    <span class="caps-warning" aria-live="polite">
                      <i class="fas fa-exclamation-triangle" aria-hidden="true"></i> Caps Lock on
                    </span>
                  `}
                </div>
              `}
            </div>

            ${n&&r`
              <div class="pw-requirements" id="pw-reqs" aria-label="Password requirements">
                ${C.map(f=>r`
                  <div key=${f.key} class=${"req-item"+(f.met?" met":"")} aria-label=${f.label+(f.met?", met":", not met")}>
                    <i class=${"fas "+(f.met?"fa-check-circle":"fa-circle")} aria-hidden="true"></i>
                    ${f.label}
                  </div>
                `)}
              </div>
            `}

            <div class="field" style="margin-top:16px">
              <label for="confirm-pw">Confirm Password</label>
              <div class="pw-wrap">
                <input
                  type=${g?"text":"password"}
                  id="confirm-pw"
                  class="input-base"
                  placeholder="Repeat your new password"
                  autocomplete="new-password"
                  required
                  aria-required="true"
                  aria-invalid=${i&&i!==n?"true":"false"}
                  aria-describedby="confirm-pw-hint"
                  value=${i}
                  onInput=${f=>m(f.target.value)}
                  disabled=${o}
                />
                <button
                  type="button"
                  class="pw-toggle"
                  onClick=${()=>h(f=>!f)}
                  aria-label=${g?"Hide confirm password":"Show confirm password"}
                  aria-pressed=${String(g)}
                >
                  <i class=${"fas "+(g?"fa-eye-slash":"fa-eye")} aria-hidden="true"></i>
                </button>
              </div>
              ${i&&i!==n&&r`
                <p id="confirm-pw-hint" style="font-size:.75rem;color:var(--danger);margin-top:5px" role="alert">
                  <i class="fas fa-times-circle" aria-hidden="true"></i> Passwords do not match
                </p>
              `}
              ${i&&i===n&&n&&r`
                <p id="confirm-pw-hint" style="font-size:.75rem;color:var(--success);margin-top:5px">
                  <i class="fas fa-check-circle" aria-hidden="true"></i> Passwords match
                </p>
              `}
            </div>

            <button
              type="submit"
              class="btn btn-gold btn-ripple"
              disabled=${o||!q}
              aria-busy=${String(o)}
            >
              ${o?r`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Resetting…`:r`<i class="fas fa-lock" aria-hidden="true"></i> Reset Password`}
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
      `}function re(){return r`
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
      `}function ne(){const[e,a]=p(1),[t,s]=p(""),[n,d]=p(""),[i,m]=p(null);function u(h){s(h),a(2)}function P(h,S){d(h),m(S||null),a(3)}function g(){a("success")}return r`
        <${F}>
          <${G} />

          <main class="page-center" id="main-content">
            <div class="card" role="main" aria-label="Password reset">

              ${e!=="success"&&r`<${Q} current=${e} />`}

              ${e===1&&r`
                <${ee} onSuccess=${u} />
              `}
              ${e===2&&r`
                <${ae}
                  email=${t}
                  onSuccess=${P}
                  onBack=${()=>a(1)}
                />
              `}
              ${e===3&&r`
                <${se}
                  email=${t}
                  otp=${n}
                  resetToken=${i}
                  onSuccess=${g}
                />
              `}
              ${e==="success"&&r`<${re} />`}

            </div>
          </main>

          <${X} />
        </${F}>
      `}Z(r`<${ne} />`,document.getElementById("app"))})();
