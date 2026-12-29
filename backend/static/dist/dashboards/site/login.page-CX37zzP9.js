import{h as $e,p as ke,a as Se}from"./htm.module-ColuG08O.js";(function(){const{h:G,render:Q}=ke,{useState:a,useEffect:O,useRef:P,useCallback:X}=Se,t=$e.bind(G);function q({size:l}){return t`<a href="/" style=${{textDecoration:"none",display:"inline-block",verticalAlign:"middle"}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`}function J(l){return new URLSearchParams(window.location.search).get(l)}const L={player:"Player",club:"Club",scout:"Scout",agent:"Agent",dco:"DCO",supervisor:"Supervisor",admin:"Admin",communication_officer:"Comm. Officer",customer_care:"Customer Care"},M={player:"fa-futbol",club:"fa-building",scout:"fa-binoculars",agent:"fa-handshake",dco:"fa-clipboard-check",supervisor:"fa-user-tie",admin:"fa-shield",communication_officer:"fa-satellite-dish",customer_care:"fa-headset"},N={player:"/player-dashboard",club:"/club-dashboard",scout:"/scout-dashboard",agent:"/agent-dashboard",dco:"/dco-dashboard",supervisor:"/supervisor-dashboard",admin:"/admin-dashboard",communication_officer:"/co-dashboard",customer_care:"/cc-dashboard"};function Y(l){return{INVALID_CREDENTIALS:"Incorrect email or password. Please try again.",ACCOUNT_SUSPENDED:"Your account has been suspended. Please contact support at enejistats@gmail.com.",ACCOUNT_DELETED:"No account found with this email address.",EMAIL_NOT_VERIFIED:"Your email is not verified. A 6-digit code has been sent — check your inbox.",RATE_LIMITED:"Too many attempts. Try again in a few minutes."}[l]||"Unable to connect. Please check your internet connection and try again."}function ee(){const[l,o]=a([]),i=X((u,s="info")=>{const h=Date.now();o(r=>[...r,{id:h,msg:u,type:s}]),setTimeout(()=>o(r=>r.filter(v=>v.id!==h)),4e3)},[]);return[l,i]}function te({toasts:l}){return t`<div class="toast-container" aria-live="polite">
      ${l.map(o=>t`<div key=${o.id} class=${"toast "+o.type}>
        <i class=${o.type==="success"?"fas fa-check-circle":o.type==="error"?"fas fa-exclamation-circle":"fas fa-info-circle"}></i>
        ${o.msg}
      </div>`)}
    </div>`}function ae({email:l,onClose:o,onSuccess:i,showToast:u}){const[s,h]=a(""),[r,v]=a(!1),[$,I]=a(!1),[w,f]=a(""),k=P(null);O(()=>{k.current&&k.current.focus()},[]);async function S(){if(!(s.length!==6||r)){v(!0),f("");try{const c=await fetch("/api/auth/verify-login-otp",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"include",body:JSON.stringify({email:l,otp:s})}),x=await c.json();if(!c.ok)throw new Error(x.detail||"Invalid code. Please try again.");u("Email verified! Logging you in…","success"),setTimeout(()=>{window.location.href=x.redirect||N[x.role]||"/"},800)}catch(c){f(c.message||"Verification failed. Please try again."),v(!1)}}}async function C(){I(!0),f("");try{const c=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"include",body:JSON.stringify({email:l,password:"__resend_otp_trigger__"})});u("A new code has been sent to your email.","info"),h("")}catch{f("Could not resend. Please try again shortly.")}finally{I(!1)}}return t`
      <div style=${"position:fixed;inset:0;background:rgba(10,10,26,.96);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1.5rem"}>
        <div style=${"background:#1e2840;border:1px solid rgba(255,255,255,.15);border-radius:20px;padding:2.5rem 2rem;max-width:420px;width:100%;text-align:center;box-shadow:0 8px 40px rgba(0,0,0,.6)"}>
          <div style="font-size:2.8rem;margin-bottom:1rem;color:var(--gold)">
            <i class="fas fa-envelope-open-text"></i>
          </div>
          <h2 style="color:#fff;font-size:1.2rem;font-weight:700;margin-bottom:8px">Verify Your Email</h2>
          <p style="color:rgba(255,255,255,.55);font-size:.85rem;margin-bottom:20px">
            We sent a 6-digit code to<br/>
            <strong style="color:var(--gold)">${l}</strong>
          </p>
          <input
            ref=${k}
            type="text"
            inputmode="numeric"
            maxlength="6"
            placeholder="000000"
            autocomplete="one-time-code"
            value=${s}
            onInput=${c=>{h(c.target.value.replace(/\D/g,"").slice(0,6)),f("")}}
            onKeyDown=${c=>{c.key==="Enter"&&S()}}
            style="font-size:2rem;letter-spacing:.5rem;text-align:center;padding:.75rem 1rem;border-radius:12px;border:2px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;width:200px;font-weight:700;outline:none;font-family:monospace;display:block;margin:0 auto"
          />
          ${w&&t`<p style="color:#f87171;font-size:.82rem;margin:10px 0 0"><i class="fas fa-exclamation-triangle"></i> ${w}</p>`}
          <button class="btn-signin" style="margin-top:18px;max-width:260px;margin-left:auto;margin-right:auto"
            onClick=${S}
            disabled=${s.length!==6||r}>
            ${r?t`<div class="spinner"></div>`:t`<i class="fas fa-check-circle"></i> Verify & Sign In`}
          </button>
          <p style="font-size:.8rem;color:rgba(255,255,255,.35);margin-top:14px">
            Didn’t get the code? 
            <button type="button"
              style="background:none;border:none;color:var(--gold);cursor:pointer;font-size:.8rem;font-weight:600;padding:0"
              onClick=${C}
              disabled=${$}>
              ${$?"Sending…":"Resend code"}
            </button>
          </p>
          <button type="button"
            style="background:none;border:none;color:rgba(255,255,255,.3);cursor:pointer;font-size:.78rem;margin-top:10px;padding:0"
            onClick=${o}>
            Cancel
          </button>
        </div>
      </div>`}function ne({onForgot:l,showToast:o}){const[i,u]=a(""),[s,h]=a(""),[r,v]=a(!1),[$,I]=a(!1),[w,f]=a(!1),[k,S]=a(""),[C]=a(J("role")),[R,_]=a(J("role")||""),[c,x]=a(null),D=P(null);O(()=>{D.current&&D.current.focus()},[]);const g=i.includes("@")&&s.length>=1;async function E(d){if(d.preventDefault(),!(!g||w)){f(!0),S("");try{const m=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"include",body:JSON.stringify({email:i,password:s})}),p=await m.json();if(!m.ok){if(p.code==="EMAIL_NOT_VERIFIED"){x(p.email||i),f(!1);return}S(Y(p.code||p.error)),f(!1);return}localStorage.setItem("enejistats_token",p.access_token),localStorage.setItem("enejistats_role",p.role),localStorage.setItem("enejistats_user_id",p.user_id),localStorage.setItem("enejistats_name",p.name),p.avatar&&localStorage.setItem("enejistats_avatar",p.avatar),$&&localStorage.setItem("enejistats_remember","true"),o("Welcome back, "+(p.name||"")+"!","success"),setTimeout(()=>{window.location.href=p.redirect||N[p.role]||"/"},700)}catch{S(Y("NETWORK")),f(!1)}}}function b(d){_(d);const m=new URL(window.location.href);m.searchParams.set("role",d),window.history.replaceState({},"",m)}return t`
      ${c?t`<${ae}
        email=${c}
        onClose=${()=>x(null)}
        showToast=${o}
      />`:null}
      <form onSubmit=${E} novalidate aria-label="Sign in form">
        ${C&&L[C]&&t`
          <div class="role-hint">
            <i class=${"fas "+(M[C]||"fa-user")}></i>
            Signing in as ${L[C]}
          </div>`}

        <h2>Welcome Back</h2>
        <p class="sub">Sign in to your EnejiStats dashboard.</p>

        <div aria-live="polite">
          ${k&&t`<div class="alert error" role="alert"><i class="fas fa-exclamation-circle"></i>${k}</div>`}
        </div>

        <div class="field">
          <label for="login-email">Email Address</label>
          <div class="input-wrap">
            <input id="login-email" ref=${D} type="email" value=${i}
              onInput=${d=>u(d.target.value)}
              placeholder="your@email.com" autocomplete="email" required />
          </div>
        </div>

        <div class="field">
          <label for="login-password">Password</label>
          <div class="input-wrap">
            <input id="login-password" type=${r?"text":"password"} value=${s}
              onInput=${d=>h(d.target.value)}
              placeholder="••••••••" autocomplete="current-password" required
              style="padding-right:2.5rem" />
            <button type="button" class="eye-btn" onClick=${()=>v(!r)}
              aria-label=${r?"Hide password":"Show password"}>
              <i class=${"fas "+(r?"fa-eye-slash":"fa-eye")}></i>
            </button>
          </div>
        </div>

        <div class="check-row">
          <label class="check-label">
            <input type="checkbox" checked=${$} onChange=${d=>I(d.target.checked)} />
            Remember me
          </label>
          <button type="button" class="forgot-link" onClick=${l}>Forgot password?</button>
        </div>

        <button type="submit" class="btn-signin" disabled=${!g||w}>
          ${w?t`<div class="spinner"></div>`:t`<span>Sign In</span>`}
        </button>

        <p class="role-pills-label" style="margin-top:1.4rem">Quick access by role:</p>
        <div class="role-pills">
          ${["player","club","scout","agent","dco","supervisor","admin"].map(d=>t`
            <button type="button" key=${d}
              class=${"role-pill"+(R===d?" active":"")}
              onClick=${()=>b(d)}>
              <i class=${"fas "+M[d]}></i> ${L[d]}
            </button>`)}
        </div>

        <p class="register-link">Don't have an account yet? <a href="/register">Register here →</a></p>
      </form>`}function se({onBack:l,showToast:o}){const[i,u]=a(1),[s,h]=a(""),[r,v]=a(!1),[$,I]=a(""),[w,f]=a(["","","","","",""]),[k,S]=a(!1),[C,R]=a(""),[_,c]=a(60),[x,D]=a(!1),g=[P(),P(),P(),P(),P(),P()],E=P(null),[b,d]=a(""),[m,p]=a(""),[z,ie]=a(!1),[V,re]=a(!1),[B,F]=a(!1),[H,T]=a(""),[le,ce]=a(4);O(()=>{if(i===2)return c(60),E.current=setInterval(()=>{c(e=>e<=1?(clearInterval(E.current),0):e-1)},1e3),()=>clearInterval(E.current)},[i]),O(()=>{if(i!==4)return;const e=setInterval(()=>ce(n=>n<=1?(clearInterval(e),window.location.href="/login",0):n-1),1e3);return()=>clearInterval(e)},[i]);function de(e){let n=0;return e.length>=8&&n++,e.length>=12&&n++,/[A-Z]/.test(e)&&n++,/[0-9]/.test(e)&&n++,/[^A-Za-z0-9]/.test(e)&&n++,n}const U=de(b),ue=["","Weak","Fair","Good","Strong","Very Strong"][Math.min(U,5)],K=["","#ef4444","#f97316","#eab308","#22c55e","#16a34a"][Math.min(U,5)],j=w.join("");function pe(e,n){const y=n.replace(/\D/g,"").slice(-1),A=[...w];A[e]=y,f(A),R(""),y&&e<5&&g[e+1].current&&g[e+1].current.focus()}function fe(e,n){n.key==="Backspace"&&!w[e]&&e>0&&g[e-1].current&&g[e-1].current.focus(),n.key==="Enter"&&j.length===6&&Z()}function ge(e){e.preventDefault();const n=e.clipboardData.getData("text").replace(/\D/g,"").slice(0,6),y=Array(6).fill("");n.split("").forEach((ve,we)=>{y[we]=ve}),f(y);const A=Math.min(n.length,5);g[A].current&&g[A].current.focus()}async function me(e){if(e.preventDefault(),!(!s.includes("@")||r)){v(!0),I("");try{await fetch("/api/auth/forgot-password",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:s})}),u(2),setTimeout(()=>g[0].current&&g[0].current.focus(),100)}catch{I("Unable to connect. Please check your connection and try again.")}finally{v(!1)}}}async function he(){if(!(x||_>0)){D(!0);try{await fetch("/api/auth/forgot-password",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:s})}),o("A new code has been sent.","info"),f(["","","","","",""]),c(60),clearInterval(E.current),E.current=setInterval(()=>{c(e=>e<=1?(clearInterval(E.current),0):e-1)},1e3),setTimeout(()=>g[0].current&&g[0].current.focus(),100)}catch{o("Could not resend. Please try again shortly.","error")}finally{D(!1)}}}async function Z(){if(!(j.length!==6||k)){S(!0),R("");try{const e=await fetch("/api/auth/verify-reset-code",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:s,otp:j})}),n=await e.json();if(!e.ok){R(n.detail||n.message||"Invalid or expired code. Please try again."),S(!1);return}u(3)}catch{R("Unable to connect. Please check your connection.")}finally{S(!1)}}}async function be(e){if(e.preventDefault(),!B){if(b.length<8){T("Password must be at least 8 characters.");return}if(b!==m){T("Passwords do not match.");return}F(!0),T("");try{const n=await fetch("/api/auth/reset-password-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:s,otp:j,new_password:b})}),y=await n.json();if(!n.ok){T(y.detail||y.message||"Reset failed. Please start again."),F(!1);return}u(4)}catch{T("Unable to connect. Please check your connection.")}finally{F(!1)}}}const ye=e=>({width:"28px",height:"28px",borderRadius:"50%",background:e?"var(--gold)":"rgba(255,255,255,0.15)",color:e?"#0f172a":"rgba(255,255,255,0.4)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:"0.72rem",fontWeight:700,flexShrink:0,border:e?"none":"1px solid rgba(255,255,255,0.2)"}),W=()=>t`
      <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:1.5rem;justify-content:center">
        ${[1,2,3,4].map(e=>t`
          <div key=${e} style=${{display:"flex",alignItems:"center",gap:"0.5rem"}}>
            <div style=${ye(i>=e)}>
              ${i>e?t`<i class="fas fa-check" style="font-size:0.65rem"/>`:e}
            </div>
            ${e<4&&t`<div style=${{width:"32px",height:"2px",background:i>e?"var(--gold)":"rgba(255,255,255,0.12)",borderRadius:"2px"}}/>`}
          </div>
        `)}
      </div>`;return i===1?t`<div>
      <button type="button" class="back-btn" onClick=${l}>
        <i class="fas fa-arrow-left"></i> Back to Sign In
      </button>
      <h2>Reset Your Password</h2>
      <p class="sub">Enter your registered email address. If an account exists, we'll send a 6-digit code.</p>
      <${W}/>
      <form onSubmit=${me} novalidate>
        <div aria-live="polite">
          ${$&&t`<div class="alert error"><i class="fas fa-exclamation-circle"></i>${$}</div>`}
        </div>
        <div class="field">
          <label for="fp-email">Email Address</label>
          <div class="input-wrap">
            <input id="fp-email" type="email" value=${s}
              onInput=${e=>{h(e.target.value),I("")}}
              placeholder="your@email.com" autocomplete="email" required />
          </div>
        </div>
        <button type="submit" class="btn-signin" disabled=${!s.includes("@")||r}>
          ${r?t`<div class="spinner"></div>`:t`<span><i class="fas fa-paper-plane"></i> Send Reset Code</span>`}
        </button>
      </form>
    </div>`:i===2?t`<div>
      <button type="button" class="back-btn" onClick=${()=>u(1)}>
        <i class="fas fa-arrow-left"></i> Back
      </button>
      <h2>Check Your Email</h2>
      <p class="sub">We sent a 6-digit code to <strong style="color:var(--gold)">${s}</strong>. Enter it below to continue.</p>
      <${W}/>
      <div style="text-align:center;margin-bottom:1.25rem">
        <div style="display:flex;gap:0.5rem;justify-content:center">
          ${w.map((e,n)=>t`
            <input key=${n}
              ref=${g[n]}
              type="text"
              inputmode="numeric"
              maxlength="1"
              value=${e}
              onInput=${y=>pe(n,y.target.value)}
              onKeyDown=${y=>fe(n,y)}
              onPaste=${n===0?ge:void 0}
              style=${{width:"44px",height:"52px",textAlign:"center",fontSize:"1.4rem",fontWeight:700,borderRadius:"10px",border:e?"2px solid var(--gold)":"2px solid rgba(255,255,255,0.2)",background:"rgba(255,255,255,0.07)",color:"#fff",outline:"none",fontFamily:"monospace",transition:"border-color 0.15s"}}
            />
          `)}
        </div>
      </div>
      ${C&&t`<div class="alert error" style="text-align:center"><i class="fas fa-exclamation-triangle"></i> ${C}</div>`}
      <button class="btn-signin" onClick=${Z} disabled=${j.length!==6||k} style="margin-top:0.5rem">
        ${k?t`<div class="spinner"></div>`:t`<span><i class="fas fa-check-circle"></i> Verify Code</span>`}
      </button>
      <p style="text-align:center;font-size:0.8rem;color:rgba(255,255,255,0.4);margin-top:1rem">
        ${_>0?t`Resend available in <strong style="color:var(--gold)">${_}s</strong>`:t`Didn't receive the code?
              <button type="button"
                style="background:none;border:none;color:var(--gold);cursor:pointer;font-size:0.8rem;font-weight:600;padding:0;margin-left:4px"
                onClick=${he} disabled=${x}>
                ${x?"Sending…":"Resend code"}
              </button>`}
      </p>
    </div>`:i===3?t`<div>
      <button type="button" class="back-btn" onClick=${()=>u(2)}>
        <i class="fas fa-arrow-left"></i> Back
      </button>
      <h2>Set New Password</h2>
      <p class="sub">Choose a strong password for your account.</p>
      <${W}/>
      <form onSubmit=${be} novalidate>
        ${H&&t`<div class="alert error"><i class="fas fa-exclamation-circle"></i>${H}</div>`}
        <div class="field">
          <label for="fp-newpw">New Password</label>
          <div class="input-wrap">
            <input id="fp-newpw" type=${z?"text":"password"} value=${b}
              onInput=${e=>{d(e.target.value),T("")}}
              placeholder="Min. 8 characters" autocomplete="new-password"
              style="padding-right:2.5rem" required />
            <button type="button" class="eye-btn" onClick=${()=>ie(!z)}>
              <i class=${"fas "+(z?"fa-eye-slash":"fa-eye")}></i>
            </button>
          </div>
          ${b.length>0&&t`
            <div style="margin-top:0.5rem">
              <div style="display:flex;gap:3px;margin-bottom:4px">
                ${[1,2,3,4,5].map(e=>t`
                  <div key=${e} style=${{flex:1,height:"4px",borderRadius:"2px",background:e<=U?K:"rgba(255,255,255,0.12)",transition:"background 0.2s"}}/>`)}
              </div>
              <div style=${{fontSize:"0.74rem",color:K,fontWeight:600}}>${ue}</div>
            </div>
          `}
        </div>
        <div class="field">
          <label for="fp-confirmpw">Confirm New Password</label>
          <div class="input-wrap">
            <input id="fp-confirmpw" type=${V?"text":"password"} value=${m}
              onInput=${e=>{p(e.target.value),T("")}}
              placeholder="Re-enter your password" autocomplete="new-password"
              style="padding-right:2.5rem" required />
            <button type="button" class="eye-btn" onClick=${()=>re(!V)}>
              <i class=${"fas "+(V?"fa-eye-slash":"fa-eye")}></i>
            </button>
          </div>
          ${m.length>0&&b!==m&&t`
            <p style="font-size:0.75rem;color:#f87171;margin-top:4px"><i class="fas fa-times-circle"></i> Passwords do not match</p>
          `}
          ${m.length>0&&b===m&&t`
            <p style="font-size:0.75rem;color:#4ade80;margin-top:4px"><i class="fas fa-check-circle"></i> Passwords match</p>
          `}
        </div>
        <button type="submit" class="btn-signin"
          disabled=${b.length<8||b!==m||B}>
          ${B?t`<div class="spinner"></div>`:t`<span><i class="fas fa-lock"></i> Reset Password</span>`}
        </button>
      </form>
    </div>`:t`<div style="text-align:center;padding:1rem 0">
      <div style="font-size:3.5rem;color:#22c55e;margin-bottom:1rem;animation:evPop .5s ease">
        <i class="fas fa-circle-check"></i>
      </div>
      <h2 style="margin-bottom:0.5rem">Password Reset!</h2>
      <p class="sub">Your password has been successfully updated. You can now sign in with your new password.</p>
      <div style="background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.25);border-radius:10px;padding:1rem;margin:1rem 0">
        <p style="font-size:0.85rem;color:#4ade80;margin:0">
          <i class="fas fa-info-circle"></i>
          Redirecting to sign in in <strong>${le}s</strong>…
        </p>
      </div>
      <a href="/login" class="btn-signin" style="display:inline-flex;text-decoration:none">
        <i class="fas fa-sign-in-alt"></i> Sign In Now
      </a>
    </div>`}function oe(){const[l,o]=a("login"),[i,u]=ee(),[s,h]=a(!0);return O(()=>{const r=localStorage.getItem("enejistats_token");if(!r){h(!1);return}fetch("/api/auth/me",{headers:{Authorization:"Bearer "+r},credentials:"include"}).then(v=>{if(v.ok){const $=localStorage.getItem("enejistats_role")||"";window.location.href=N[$]||"/"}else localStorage.clear(),h(!1)}).catch(()=>h(!1))},[]),s?t`<div style="display:flex;align-items:center;justify-content:center;height:100vh;color:rgba(255,255,255,0.5)">
      <div class="spinner" style="width:32px;height:32px;border-color:rgba(255,255,255,0.2);border-top-color:var(--gold)"></div>
    </div>`:t`
      <${te} toasts=${i} />
      <div class="page">
        <div class="left-panel">
          <${q} size=${34}/>
          <h2 class="lp-heading">Nigeria's Trusted<br/>Football Data Platform</h2>
          <p class="lp-sub">Connecting players, clubs, scouts and agents through verified, data-driven football intelligence.</p>
          <ul class="lp-features">
            <li><i class="fas fa-check-circle"></i> Verified match statistics</li>
            <li><i class="fas fa-check-circle"></i> Players, Clubs, Scouts & Agents</li>
            <li><i class="fas fa-check-circle"></i> Live leaderboards & competitions</li>
            <li><i class="fas fa-check-circle"></i> Secure, data-driven talent tracking</li>
          </ul>
          <blockquote class="lp-quote">"Every stat, every match, every moment — verified."</blockquote>
          <p class="lp-cta">Don't have an account? <a href="/register">Register here →</a></p>
        </div>

        <div class="right-panel">
          <div>
            <div class="mobile-logo">
              <${q} size=${24}/>
              <p class="mobile-tagline">Nigeria's Trusted Football Data Platform</p>
            </div>
            <div class="form-card">
              ${l==="login"?t`<${ne} onForgot=${()=>o("forgot")} showToast=${u} />`:t`<${se} onBack=${()=>o("login")} showToast=${u} />`}
            </div>
          </div>
        </div>
      </div>`}Q(t`<${oe} />`,document.getElementById("app"))})();
