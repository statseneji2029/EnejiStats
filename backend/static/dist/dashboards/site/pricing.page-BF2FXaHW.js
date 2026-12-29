import{h as ne,p as se,a as ie}from"./htm.module-ColuG08O.js";import{u as oe}from"./live-CWmC00by.js";(function(){const{h:O,render:U}=se,{useState:c,useEffect:P,useRef:B}=ie,n=ne.bind(O),D=new Date().getFullYear(),y=a=>"₦"+Number(a).toLocaleString("en-NG",{maximumFractionDigits:0});function k(){return n`<a href="/" style=${{textDecoration:"none",display:"inline-block",verticalAlign:"middle"}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`}function H(){const[a,s]=c(!1);return n`<header class="site-header">
      <div class="header-stripe"/>
      <div class="header-inner">
        <${k}/>
        <nav class="nav-desktop">
          <a href="/">Home</a><a href="/about">About</a><a href="/livescore">Livescore</a>
          <div class="dropdown">
            <a href="#">Stats Area <i class="fas fa-chevron-down" style="font-size:0.65rem"/></a>
            <div class="dropdown-menu"><a href="/browse">Browse</a></div>
          </div>
          <a href="/leaderboard">Leaderboard</a>
          <a href="/competitions">Competitions & Trials</a>
          <a href="/pricing" class="active">Pricing</a>
          <a href="/contact">Contact</a>
          <a href="/register" class="btn-nav">Register / Sign In</a>
        </nav>
        <button class="hamburger" onClick=${()=>s(!0)}><span/><span/><span/></button>
      </div>
      <div class=${"mobile-nav"+(a?" open":"")}>
        <div class="mobile-nav-top"><${k}/><button class="close-btn" onClick=${()=>s(!1)}><i class="fas fa-times"/></button></div>
        <a href="/" onClick=${()=>s(!1)}>Home</a>
        <a href="/about" onClick=${()=>s(!1)}>About</a>
        <a href="/livescore" onClick=${()=>s(!1)}>Livescore</a>
        <a href="/browse" onClick=${()=>s(!1)}>Browse</a>
        <a href="/leaderboard" onClick=${()=>s(!1)}>Leaderboard</a>
        <a href="/competitions" onClick=${()=>s(!1)}>Competitions & Trials</a>
        <a href="/pricing" class="active" onClick=${()=>s(!1)}>Pricing</a>
        <a href="/contact" onClick=${()=>s(!1)}>Contact</a>
        <a href="/register" style="color:var(--gold);font-weight:700" onClick=${()=>s(!1)}>Register / Sign In</a>
      </div>
    </header>`}function M(){return n`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${k}/>
          <p style="margin-top:0.75rem">Nigeria's trusted football data platform. Tracking talent with precision, integrity and reliability.</p>
        </div>
        <div class="footer-col"><h4>Quick Links</h4><ul>
          <li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/livescore">Livescore</a></li>
          <li><a href="/pricing">Pricing</a></li><li><a href="/leaderboard">Leaderboard</a></li>
          <li><a href="/contact">Contact</a></li><li><a href="/register">Register</a></li>
        </ul></div>
        <div class="footer-col"><h4>For Users</h4><ul>
          <li><a href="/browse">Player Stats</a></li><li><a href="/browse?type=clubs">Club Stats</a></li>
          <li><a href="/register?role=dco">Become a Data Scout</a></li>
          <li><a href="/register?role=scout">Become a Scout</a></li>
        </ul></div>
        <div class="footer-col"><h4>Connect</h4><ul>
          <li><a href="mailto:enejistats@gmail.com"><i class="fas fa-envelope" style="width:16px"/> enejistats@gmail.com</a></li>
          <li><span style="color:var(--muted)"><i class="fas fa-location-dot" style="width:16px"/> Lagos, Nigeria</span></li>
        </ul></div>
      </div>
      <div class="footer-bottom">
        <span>© ${D} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`}const z=[{q:"What are tokens used for?",a:"Tokens are the in-platform currency used to request match statistics. The token cost depends on the relevant role and level/action."},{q:"Can I cancel my subscription anytime?",a:"Yes. You can cancel your subscription at any time from your dashboard. Your subscription benefits remain active until the end of the billing period."},{q:"Do unused tokens roll over?",a:"Yes. Tokens do not expire and roll over month to month. They remain in your account until you use them."},{q:"What payment methods do you accept?",a:"Choose an available payment option at checkout. EnejiStats supports configured Flutterwave and OPay Checkout gateways, with bank transfer available in supported account workflows."},{q:"Is there a free trial?",a:"The available subscription tiers and their prices are loaded from the live EnejiStats pricing configuration."},{q:"Can I switch between plans?",a:"Plan changes are handled through the authenticated account/dashboard payment flow."}],G=[{feature:"Public profile page",player:!0,club:!0,scout:!0,agent:!0},{feature:"Leaderboard ranking",player:!0,club:!0,scout:!1,agent:!1},{feature:"Verified badge",player:"Plan dependent",club:"Plan dependent",scout:"Plan dependent",agent:"Plan dependent"},{feature:"Token discounts",player:"Plan dependent",club:"Plan dependent",scout:"Plan dependent",agent:"Plan dependent"},{feature:"PDF report export",player:"Plan dependent",club:"Plan dependent",scout:"Plan dependent",agent:"Plan dependent"},{feature:"Analytics dashboard",player:!1,club:"Plan dependent",scout:"Plan dependent",agent:"Plan dependent"},{feature:"Priority support",player:"Plan dependent",club:"Plan dependent",scout:"Plan dependent",agent:"Plan dependent"}];function f({val:a}){return a===!0?n`<i class="fas fa-check chk-y"/>`:a===!1?n`<i class="fas fa-minus chk-n"/>`:n`<span style="color:var(--gold);font-size:0.8rem;font-weight:600">${a}</span>`}const Y=[{id:"player",label:"Players",icon:"fa-futbol"},{id:"club",label:"Clubs",icon:"fa-shield-halved"},{id:"scout",label:"Scouts",icon:"fa-binoculars"},{id:"agent",label:"Agents",icon:"fa-handshake"}],C=[{id:"professional",label:"Professional"},{id:"semi_professional",label:"Semi-Professional"},{id:"academy",label:"Academy"},{id:"university",label:"University"},{id:"local",label:"Local"},{id:"other",label:"Other"}];function S(a){var s,r;return{id:a.id||a.plan_id||a.key||"plan-"+Math.random().toString(36).slice(2),key:a.key||a.plan_key||"",name:a.name||a.title||a.key||"Plan",price:Number((r=(s=a.price)!=null?s:a.amount)!=null?r:0),months:Number(a.months||1),discount:a.discount||"",popular:!!(a.popular||a.featured),description:a.description||"",features:Array.isArray(a.features)?a.features.map(d=>typeof d=="string"?{text:d,inc:!0}:d):[]}}function _(a){var s,r,d;return{id:a.id||a.package_id||a.key||"token-"+Math.random().toString(36).slice(2),amount:Number((r=(s=a.tokens)!=null?s:a.amount)!=null?r:0),price:Number((d=a.price)!=null?d:0),bonus:a.bonus_tokens?"+ "+a.bonus_tokens+" bonus":a.bonus||null,label:a.label||""}}function J(){const[a,s]=c("player"),[r,d]=c("professional"),[h,Q]=c(null),[T,A]=c(null),[m,V]=c(null),[W,x]=c([]),[j,L]=c(null),[$,E]=c("flutterwave"),[K,N]=c(!0),[I,F]=c(""),u=(e,t="info")=>{const o=Date.now()+Math.random();x(i=>[...i,{id:o,message:e,type:t}]),setTimeout(()=>x(i=>i.filter(l=>l.id!==o)),5e3)},v=(new URLSearchParams(window.location.search).get("country")||"NG").trim().toUpperCase(),g=oe(["platform_settings","admin_settings"],5e3),R=B(g);P(()=>{let e=!1;const t=R.current!==g;return R.current=g,(async()=>{t||(N(!0),F(""));try{const i=await fetch("/api/config/pricing?country="+encodeURIComponent(v),{credentials:"same-origin",headers:{Accept:"application/json"}});if(!i.ok)throw new Error("Pricing API returned "+i.status);const l=await i.json();if(!l||typeof l!="object")throw new Error("Invalid pricing response");e||(Q(l),A(Array.isArray(l.topup_packages)?l.topup_packages:null))}catch{!e&&!t&&(F("Live pricing could not be loaded. Please refresh and try again."),A(null))}finally{e||N(!1)}})(),()=>{e=!0}},[v,g]),P(()=>{const e=new URLSearchParams(window.location.search);if(e.get("payment")!=="complete")return;const t=e.get("transaction_id")||e.get("transaction_id"),o=e.get("tx_ref")||sessionStorage.getItem("enejistats_pending_tx_ref");!t||!o||fetch("/api/public/payments/verify",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({transaction_id:t,tx_ref:o})}).then(async i=>({ok:i.ok,data:await i.json()})).then(({data:i})=>{i.verified?u("Payment verified successfully.","success"):u("Payment could not be verified. Please contact support if you were charged.","error"),sessionStorage.removeItem("enejistats_pending_tx_ref")}).catch(()=>u("Payment verification could not be completed. Please contact support if you were charged.","error"))},[]);const X=()=>{var t;if(!h)return[];const e=(t=h.subscription_plans)==null?void 0:t[a];return a==="player"||a==="club"?Array.isArray(e==null?void 0:e[r])?e[r].map(S):[]:Array.isArray(e)?e.map(S):[]},Z=()=>{var t;if(!h)return[];const e=(t=h.token_packages)==null?void 0:t[a];return a==="player"||a==="club"?Array.isArray(e==null?void 0:e[r])?e[r].map(_):[]:Array.isArray(e)?e.map(_):[]},w=async(e,t="subscription")=>{const o=localStorage.getItem("enejistats_token");if(!o){u("Please register or sign in to continue.","info"),setTimeout(()=>window.location.href="/register",1e3);return}if(!e||!Number(e.price)||Number(e.price)<=0){u("This item is not available for online purchase.","error");return}L(e.id);try{const i={amount:Number(e.price),description:(e.name||e.label||`${e.amount||""} Tokens`)+" — "+t,type:t==="tokens"?"token":t,plan_id:e.id||null,package_id:e.id||null,role:a,level:a==="player"||a==="club"?r:null,plan_key:e.key||null,tokens:Number(e.amount||0)||null,email:localStorage.getItem("enejistats_email")||null,name:localStorage.getItem("enejistats_name")||null};if(t==="topup"){const l=await fetch("/api/public/payments/initiate?country="+encodeURIComponent(v),{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(i)}),p=await l.json().catch(()=>({}));if(!l.ok)throw new Error(p.detail||p.message||"Unable to start payment");if(!p.link)throw new Error(p.message||"Flutterwave is not configured for top-ups");sessionStorage.setItem("enejistats_pending_tx_ref",p.tx_ref||""),window.location.href=p.link}else{const l=$==="opay"?"/api/payment/opay/intent":"/api/payment/flutterwave/intent",p={paymentType:t==="tokens"?"TOKEN_PURCHASE":"SUBSCRIPTION",selectedPlan:e.key||e.id,role:a,level:a==="player"||a==="club"?r:null,tokens:t==="tokens"?Number(e.amount||e.tokens||0):void 0},q=await fetch(l,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:"Bearer "+o},body:JSON.stringify(p)}),b=await q.json().catch(()=>({}));if(!q.ok)throw new Error(b.detail||b.message||"Unable to start payment");if(!b.checkout_url)throw new Error("The payment gateway did not return a checkout URL.");window.location.href=b.checkout_url}}catch(i){L(null),u(i.message||"Failed to start payment. Please try again.","error")}},ee=X(),ae=Z(),te=Array.isArray(T)?T.map(e=>({id:e.id||e.package_id||Math.random(),name:e.name||e.label||"Package",price:Number(e.price||0),description:e.description||""})):[];return n`<div>
      <${H}/>
      <div class="toast-container">
        ${W.map(e=>n`<div key=${e.id} class=${"toast "+e.type}><i class=${"fas "+(e.type==="success"?"fa-check-circle":"fa-info-circle")}/> ${e.message}</div>`)}
      </div>

      <section class="hero">
        <h1><i class="fas fa-layer-group" style="color:var(--gold)"/> Simple, Transparent Pricing</h1>
        <p>Live prices are loaded from the EnejiStats pricing service. Country: ${v}.</p>
      </section>

      <div class="role-tabs">
        ${Y.map(e=>n`<button key=${e.id} class=${"role-tab"+(a===e.id?" active":"")} onClick=${()=>s(e.id)}>
          <i class=${"fas "+e.icon}/> ${e.label}
        </button>`)}
      </div>

      ${(a==="player"||a==="club")&&n`<div class="container" style="padding-top:1.25rem">
        <label style="display:block;max-width:360px;margin:0 auto;color:var(--muted);font-size:.85rem;font-weight:600">
          ${a==="player"?"Player":"Club"} level
          <select value=${r} onChange=${e=>d(e.target.value)} style="display:block;width:100%;margin-top:.4rem;background:var(--dark-bg);color:#fff;border:1px solid var(--line);border-radius:8px;padding:.7rem;font:inherit">
            ${C.map(e=>n`<option value=${e.id}>${e.label}</option>`)}
          </select>
        </label>
      </div>`}

      <section class="plans-section">
        <div class="container">
          ${K?n`<div style="text-align:center;color:var(--muted);padding:2rem"><i class="fas fa-spinner fa-spin"/> Loading live pricing…</div>`:I?n`<div style="text-align:center;color:var(--danger);padding:2rem">${I}</div>`:n`<div class="gateway-choice" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 18px;padding:14px;border:1px solid var(--border);border-radius:12px">
            <strong>Payment gateway:</strong>
            <label><input type="radio" name="pricing-gateway" checked=${$==="flutterwave"} onChange=${()=>E("flutterwave")}/> Flutterwave</label>
            <label><input type="radio" name="pricing-gateway" checked=${$==="opay"} onChange=${()=>E("opay")}/> OPay Checkout</label>
            <span style="font-size:.78rem;color:var(--muted)">Gateway availability depends on your account and administrator configuration.</span>
          </div>
          <div class="plans-grid">
              ${ee.map(e=>{var t;return n`<div class=${"plan-card"+(e.popular?" featured":"")} key=${e.id}>
                ${e.popular&&n`<div class="popular-badge"><i class="fas fa-star"/> Popular</div>`}
                <div class="plan-name">${e.name}</div>
                <div class="plan-desc">${e.description||(a==="player"||a==="club"?`${((t=C.find(o=>o.id===r))==null?void 0:t.label)||r} ${a} subscription`:"EnejiStats "+a+" subscription")}</div>
                <div class="plan-price">
                  <div class="plan-price-main">${y(e.price)}<span class="plan-price-period">/${e.months===12?"yr":e.months===3?"3 mo":"mo"}</span></div>
                  ${e.discount&&n`<div class="token-bonus">${e.discount}</div>`}
                </div>
                <div class="plan-features">
                  ${e.features.length?e.features.map((o,i)=>n`<div key=${i} class=${"plan-feature "+(o.inc!==!1?"inc":"exc")}><i class=${"fas "+(o.inc!==!1?"fa-check":"fa-times")}/><span>${o.text||o}</span></div>`):n`<div class="plan-feature inc"><i class="fas fa-check"/><span>Access according to this subscription tier</span></div>`}
                </div>
                <button class=${"btn-plan "+(e.popular?"btn-plan-gold":"btn-plan-outline")} onClick=${()=>w({...e,name:e.name},"subscription")} disabled=${j===e.id}>
                  ${j===e.id?n`<i class="fas fa-spinner fa-spin"/> Processing…`:"Subscribe Now"}
                </button>
              </div>`})}
            </div>`}
        </div>
      </section>

      <section class="tokens-section">
        <div class="container">
          <h2 class="section-title"><i class="fas fa-coins" style="color:var(--gold)"/> Token Packages</h2>
          <p class="section-sub">Token packages are resolved from the same live pricing service.</p>
          <div class="tokens-grid">
            ${ae.map(e=>n`<div key=${e.id} class="token-card" onClick=${()=>w({...e,name:`${e.amount} Tokens`},"tokens")}>
              <div class="token-amount">${e.amount}</div><div class="token-label">Tokens</div><div class="token-price">${y(e.price)}</div>
              ${e.bonus&&n`<div class="token-bonus"><i class="fas fa-gift"/> ${e.bonus}</div>`}
              ${e.label&&n`<div class="token-label" style="margin-top:.4rem">${e.label}</div>`}
            </div>`)}
          </div>
        </div>
      </section>

      <section class="topup-section">
        <div class="container">
          <h2 class="section-title"><i class="fas fa-plus-circle" style="color:var(--gold)"/> Top-Up Packages</h2>
          <p class="section-sub">One-time purchases loaded from the EnejiStats public top-up catalogue.</p>
          <div class="topup-grid">
            ${te.map(e=>n`<div key=${e.id} class="topup-card"><div class="topup-name">${e.name}</div><div class="topup-price">${y(e.price)}</div><div class="topup-desc">${e.description}</div><button class="btn-topup" onClick=${()=>w({...e},"topup")}>Buy Now</button></div>`)}
          </div>
        </div>
      </section>

      <section class="compare-section"><div class="container"><h2 class="section-title">Full Feature Comparison</h2><div class="compare-wrap"><table class="compare-table"><thead><tr><th>Feature</th><th>Player</th><th>Club</th><th>Scout</th><th>Agent</th></tr></thead><tbody>${G.map((e,t)=>n`<tr key=${t}><td style="font-weight:600">${e.feature}</td><td><${f} val=${e.player}/></td><td><${f} val=${e.club}/></td><td><${f} val=${e.scout}/></td><td><${f} val=${e.agent}/></td></tr>`)}</tbody></table></div></div></section>

      <section class="faq-section"><div class="container"><h2 class="section-title">Pricing FAQ</h2><div class="faq-list">${z.map((e,t)=>n`<div key=${t} class="faq-item"><button class=${"faq-q"+(m===t?" open":"")} onClick=${()=>V(m===t?null:t)}>${e.q}<i class=${"fas "+(m===t?"fa-chevron-up":"fa-chevron-down")}/></button><div class=${"faq-a"+(m===t?" open":"")}>${e.a}</div></div>`)}</div></div></section>
      <${M}/>
    </div>`}U(n`<${J}/>`,document.getElementById("app"))})();
