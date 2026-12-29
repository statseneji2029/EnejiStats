// @ts-nocheck
/**
 * EnejiStats — Pricing page.
 *
 * Moved from the inline script of templates/pricing.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './pricing.css';
import { useLiveVersion } from '../../lib/live';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useRef}=preactHooks;
  const html=htm.bind(h);
  const year=new Date().getFullYear();
  const fmt=n=>'₦'+Number(n).toLocaleString('en-NG',{maximumFractionDigits:0});

  function Logo(){
    return html`<a href="/" style=${{textDecoration:'none',display:'inline-block',verticalAlign:'middle'}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`;
  }

  function Header(){
    const [open,setOpen]=useState(false);
    return html`<header class="site-header">
      <div class="header-stripe"/>
      <div class="header-inner">
        <${Logo}/>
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
        <button class="hamburger" onClick=${()=>setOpen(true)}><span/><span/><span/></button>
      </div>
      <div class=${'mobile-nav'+(open?' open':'')}>
        <div class="mobile-nav-top"><${Logo}/><button class="close-btn" onClick=${()=>setOpen(false)}><i class="fas fa-times"/></button></div>
        <a href="/" onClick=${()=>setOpen(false)}>Home</a>
        <a href="/about" onClick=${()=>setOpen(false)}>About</a>
        <a href="/livescore" onClick=${()=>setOpen(false)}>Livescore</a>
        <a href="/browse" onClick=${()=>setOpen(false)}>Browse</a>
        <a href="/leaderboard" onClick=${()=>setOpen(false)}>Leaderboard</a>
        <a href="/competitions" onClick=${()=>setOpen(false)}>Competitions & Trials</a>
        <a href="/pricing" class="active" onClick=${()=>setOpen(false)}>Pricing</a>
        <a href="/contact" onClick=${()=>setOpen(false)}>Contact</a>
        <a href="/register" style="color:var(--gold);font-weight:700" onClick=${()=>setOpen(false)}>Register / Sign In</a>
      </div>
    </header>`;
  }

  function Footer(){
    return html`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${Logo}/>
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
        <span>© ${year} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`;
  }

  const FAQ_ITEMS=[
    {q:'What are tokens used for?',a:'Tokens are the in-platform currency used to request match statistics. The token cost depends on the relevant role and level/action.'},
    {q:'Can I cancel my subscription anytime?',a:'Yes. You can cancel your subscription at any time from your dashboard. Your subscription benefits remain active until the end of the billing period.'},
    {q:'Do unused tokens roll over?',a:'Yes. Tokens do not expire and roll over month to month. They remain in your account until you use them.'},
    {q:'What payment methods do you accept?',a:'Choose an available payment option at checkout. EnejiStats supports configured Flutterwave and OPay Checkout gateways, with bank transfer available in supported account workflows.'},
    {q:'Is there a free trial?',a:'The available subscription tiers and their prices are loaded from the live EnejiStats pricing configuration.'},
    {q:'Can I switch between plans?',a:'Plan changes are handled through the authenticated account/dashboard payment flow.'},
  ];

  const COMPARE_ROWS=[
    {feature:'Public profile page',player:true,club:true,scout:true,agent:true},
    {feature:'Leaderboard ranking',player:true,club:true,scout:false,agent:false},
    {feature:'Verified badge',player:'Plan dependent',club:'Plan dependent',scout:'Plan dependent',agent:'Plan dependent'},
    {feature:'Token discounts',player:'Plan dependent',club:'Plan dependent',scout:'Plan dependent',agent:'Plan dependent'},
    {feature:'PDF report export',player:'Plan dependent',club:'Plan dependent',scout:'Plan dependent',agent:'Plan dependent'},
    {feature:'Analytics dashboard',player:false,club:'Plan dependent',scout:'Plan dependent',agent:'Plan dependent'},
    {feature:'Priority support',player:'Plan dependent',club:'Plan dependent',scout:'Plan dependent',agent:'Plan dependent'},
  ];

  function CheckCell({val}){
    if(val===true)return html`<i class="fas fa-check chk-y"/>`;
    if(val===false)return html`<i class="fas fa-minus chk-n"/>`;
    return html`<span style="color:var(--gold);font-size:0.8rem;font-weight:600">${val}</span>`;
  }

  const roleLabels=[
    {id:'player',label:'Players',icon:'fa-futbol'},
    {id:'club',label:'Clubs',icon:'fa-shield-halved'},
    {id:'scout',label:'Scouts',icon:'fa-binoculars'},
    {id:'agent',label:'Agents',icon:'fa-handshake'},
  ];

  const LEVELS=[
    {id:'professional',label:'Professional'},
    {id:'semi_professional',label:'Semi-Professional'},
    {id:'academy',label:'Academy'},
    {id:'university',label:'University'},
    {id:'local',label:'Local'},
    {id:'other',label:'Other'},
  ];

  function normalisePlan(p){
    return {
      id:p.id||p.plan_id||p.key||('plan-'+Math.random().toString(36).slice(2)),
      key:p.key||p.plan_key||'',
      name:p.name||p.title||p.key||'Plan',
      price:Number(p.price??p.amount??0),
      months:Number(p.months||1),
      discount:p.discount||'',
      popular:!!(p.popular||p.featured),
      description:p.description||'',
      features:Array.isArray(p.features)?p.features.map(f=>typeof f==='string'?{text:f,inc:true}:f):[],
    };
  }

  function normalisePackage(p){
    return {
      id:p.id||p.package_id||p.key||('token-'+Math.random().toString(36).slice(2)),
      amount:Number(p.tokens??p.amount??0),
      price:Number(p.price??0),
      bonus:p.bonus_tokens?'+ '+p.bonus_tokens+' bonus':(p.bonus||null),
      label:p.label||'',
    };
  }

  function App(){
    const [roleTab,setRoleTab]=useState('player');
    const [level,setLevel]=useState('professional');
    const [pricing,setPricing]=useState(null);
    const [topups,setTopups]=useState(null);
    const [openFaq,setOpenFaq]=useState(null);
    const [toasts,setToasts]=useState([]);
    const [processing,setProcessing]=useState(null);
    const [selectedGateway,setSelectedGateway]=useState('flutterwave');
    const [loading,setLoading]=useState(true);
    const [loadError,setLoadError]=useState('');

    const addToast=(message,type='info')=>{
      const id=Date.now()+Math.random();
      setToasts(t=>[...t,{id,message,type}]);
      setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)),5000);
    };

    const country=(new URLSearchParams(window.location.search).get('country')||'NG').trim().toUpperCase();

    // Live: prices changed by the administrators show without a page reload.
    const live=useLiveVersion(['platform_settings','admin_settings'],5000);
    const liveSeen=useRef(live);
    useEffect(()=>{
      let cancelled=false;
      const background=liveSeen.current!==live;      // a live update reloads behind what is on screen
      liveSeen.current=live;
      const load=async()=>{
        if(!background){setLoading(true);setLoadError('');}
        try{
          const res=await fetch('/api/config/pricing?country='+encodeURIComponent(country),{credentials:'same-origin',headers:{Accept:'application/json'}});
          if(!res.ok)throw new Error('Pricing API returned '+res.status);
          const data=await res.json();
          if(!data||typeof data!=='object')throw new Error('Invalid pricing response');
          if(!cancelled){setPricing(data);setTopups(Array.isArray(data.topup_packages)?data.topup_packages:null);}
        }catch(e){
          if(!cancelled&&!background){setLoadError('Live pricing could not be loaded. Please refresh and try again.');setTopups(null);}
        }finally{if(!cancelled)setLoading(false);}
      };
      load();
      return()=>{cancelled=true;};
    },[country,live]);

    useEffect(()=>{
      const params=new URLSearchParams(window.location.search);
      if(params.get('payment')!=='complete')return;
      const transactionId=params.get('transaction_id')||params.get('transaction_id'.toString());
      const txRef=params.get('tx_ref')||sessionStorage.getItem('enejistats_pending_tx_ref');
      if(!transactionId||!txRef)return;
      fetch('/api/public/payments/verify',{
        method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({transaction_id:transactionId,tx_ref:txRef})
      }).then(async r=>({ok:r.ok,data:await r.json()})).then(({data})=>{
        if(data.verified)addToast('Payment verified successfully.','success');
        else addToast('Payment could not be verified. Please contact support if you were charged.','error');
        sessionStorage.removeItem('enejistats_pending_tx_ref');
      }).catch(()=>addToast('Payment verification could not be completed. Please contact support if you were charged.','error'));
    },[]);

    const plansForRole=()=>{
      if(!pricing)return [];
      const source=pricing.subscription_plans?.[roleTab];
      if(roleTab==='player'||roleTab==='club')return Array.isArray(source?.[level])?source[level].map(normalisePlan):[];
      return Array.isArray(source)?source.map(normalisePlan):[];
    };

    const tokensForRole=()=>{
      if(!pricing)return [];
      const source=pricing.token_packages?.[roleTab];
      if(roleTab==='player'||roleTab==='club')return Array.isArray(source?.[level])?source[level].map(normalisePackage):[];
      return Array.isArray(source)?source.map(normalisePackage):[];
    };

    const handleCheckout=async(item,type='subscription')=>{
      const token=localStorage.getItem('enejistats_token');
      if(!token){addToast('Please register or sign in to continue.','info');setTimeout(()=>window.location.href='/register',1000);return;}
      if(!item||!Number(item.price)||Number(item.price)<=0){addToast('This item is not available for online purchase.','error');return;}
      setProcessing(item.id);
      try{
        const body={
          amount:Number(item.price),
          description:(item.name||item.label||`${item.amount||''} Tokens`)+' — '+type,
          type:type==='tokens'?'token':type,
          plan_id:item.id||null,
          package_id:item.id||null,
          role:roleTab,
          level:(roleTab==='player'||roleTab==='club')?level:null,
          plan_key:item.key||null,
          tokens:Number(item.amount||0)||null,
          email:localStorage.getItem('enejistats_email')||null,
          name:localStorage.getItem('enejistats_name')||null,
        };
        if(type==='topup'){
          const res=await fetch('/api/public/payments/initiate?country='+encodeURIComponent(country),{
            method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body)
          });
          const data=await res.json().catch(()=>({}));
          if(!res.ok)throw new Error(data.detail||data.message||'Unable to start payment');
          if(!data.link)throw new Error(data.message||'Flutterwave is not configured for top-ups');
          sessionStorage.setItem('enejistats_pending_tx_ref',data.tx_ref||'');
          window.location.href=data.link;
        }else{
          const gatewayPath=selectedGateway==='opay'?'/api/payment/opay/intent':'/api/payment/flutterwave/intent';
          const gatewayBody={paymentType:type==='tokens'?'TOKEN_PURCHASE':'SUBSCRIPTION',selectedPlan:item.key||item.id,role:roleTab,level:(roleTab==='player'||roleTab==='club')?level:null,tokens:type==='tokens'?Number(item.amount||item.tokens||0):undefined};
          const res=await fetch(gatewayPath,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json','Authorization':'Bearer '+token},body:JSON.stringify(gatewayBody)});
          const data=await res.json().catch(()=>({}));
          if(!res.ok)throw new Error(data.detail||data.message||'Unable to start payment');
          if(!data.checkout_url)throw new Error('The payment gateway did not return a checkout URL.');
          window.location.href=data.checkout_url;
        }
      }catch(e){
        setProcessing(null);addToast(e.message||'Failed to start payment. Please try again.','error');
      }
    };

    const activePlans=plansForRole();
    const activeTokens=tokensForRole();
    const activeTopups=Array.isArray(topups)?topups.map(t=>({id:t.id||t.package_id||Math.random(),name:t.name||t.label||'Package',price:Number(t.price||0),description:t.description||''})):[];

    return html`<div>
      <${Header}/>
      <div class="toast-container">
        ${toasts.map(t=>html`<div key=${t.id} class=${'toast '+t.type}><i class=${'fas '+(t.type==='success'?'fa-check-circle':'fa-info-circle')}/> ${t.message}</div>`)}
      </div>

      <section class="hero">
        <h1><i class="fas fa-layer-group" style="color:var(--gold)"/> Simple, Transparent Pricing</h1>
        <p>Live prices are loaded from the EnejiStats pricing service. Country: ${country}.</p>
      </section>

      <div class="role-tabs">
        ${roleLabels.map(r=>html`<button key=${r.id} class=${'role-tab'+(roleTab===r.id?' active':'')} onClick=${()=>setRoleTab(r.id)}>
          <i class=${'fas '+r.icon}/> ${r.label}
        </button>`)}
      </div>

      ${(roleTab==='player'||roleTab==='club')&&html`<div class="container" style="padding-top:1.25rem">
        <label style="display:block;max-width:360px;margin:0 auto;color:var(--muted);font-size:.85rem;font-weight:600">
          ${roleTab==='player'?'Player':'Club'} level
          <select value=${level} onChange=${e=>setLevel(e.target.value)} style="display:block;width:100%;margin-top:.4rem;background:var(--dark-bg);color:#fff;border:1px solid var(--line);border-radius:8px;padding:.7rem;font:inherit">
            ${LEVELS.map(l=>html`<option value=${l.id}>${l.label}</option>`)}
          </select>
        </label>
      </div>`}

      <section class="plans-section">
        <div class="container">
          ${loading?html`<div style="text-align:center;color:var(--muted);padding:2rem"><i class="fas fa-spinner fa-spin"/> Loading live pricing…</div>`:
            loadError?html`<div style="text-align:center;color:var(--danger);padding:2rem">${loadError}</div>`:
            html`<div class="gateway-choice" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 18px;padding:14px;border:1px solid var(--border);border-radius:12px">
            <strong>Payment gateway:</strong>
            <label><input type="radio" name="pricing-gateway" checked=${selectedGateway==='flutterwave'} onChange=${()=>setSelectedGateway('flutterwave')}/> Flutterwave</label>
            <label><input type="radio" name="pricing-gateway" checked=${selectedGateway==='opay'} onChange=${()=>setSelectedGateway('opay')}/> OPay Checkout</label>
            <span style="font-size:.78rem;color:var(--muted)">Gateway availability depends on your account and administrator configuration.</span>
          </div>
          <div class="plans-grid">
              ${activePlans.map(plan=>html`<div class=${'plan-card'+(plan.popular?' featured':'')} key=${plan.id}>
                ${plan.popular&&html`<div class="popular-badge"><i class="fas fa-star"/> Popular</div>`}
                <div class="plan-name">${plan.name}</div>
                <div class="plan-desc">${plan.description||((roleTab==='player'||roleTab==='club')?`${LEVELS.find(x=>x.id===level)?.label||level} ${roleTab} subscription`:'EnejiStats '+roleTab+' subscription')}</div>
                <div class="plan-price">
                  <div class="plan-price-main">${fmt(plan.price)}<span class="plan-price-period">/${plan.months===12?'yr':plan.months===3?'3 mo':'mo'}</span></div>
                  ${plan.discount&&html`<div class="token-bonus">${plan.discount}</div>`}
                </div>
                <div class="plan-features">
                  ${plan.features.length?plan.features.map((f,i)=>html`<div key=${i} class=${'plan-feature '+(f.inc!==false?'inc':'exc')}><i class=${'fas '+(f.inc!==false?'fa-check':'fa-times')}/><span>${f.text||f}</span></div>`):html`<div class="plan-feature inc"><i class="fas fa-check"/><span>Access according to this subscription tier</span></div>`}
                </div>
                <button class=${'btn-plan '+(plan.popular?'btn-plan-gold':'btn-plan-outline')} onClick=${()=>handleCheckout({...plan,name:plan.name},'subscription')} disabled=${processing===plan.id}>
                  ${processing===plan.id?html`<i class="fas fa-spinner fa-spin"/> Processing…`:'Subscribe Now'}
                </button>
              </div>`)}
            </div>`}
        </div>
      </section>

      <section class="tokens-section">
        <div class="container">
          <h2 class="section-title"><i class="fas fa-coins" style="color:var(--gold)"/> Token Packages</h2>
          <p class="section-sub">Token packages are resolved from the same live pricing service.</p>
          <div class="tokens-grid">
            ${activeTokens.map(t=>html`<div key=${t.id} class="token-card" onClick=${()=>handleCheckout({...t,name:`${t.amount} Tokens`},'tokens')}>
              <div class="token-amount">${t.amount}</div><div class="token-label">Tokens</div><div class="token-price">${fmt(t.price)}</div>
              ${t.bonus&&html`<div class="token-bonus"><i class="fas fa-gift"/> ${t.bonus}</div>`}
              ${t.label&&html`<div class="token-label" style="margin-top:.4rem">${t.label}</div>`}
            </div>`)}
          </div>
        </div>
      </section>

      <section class="topup-section">
        <div class="container">
          <h2 class="section-title"><i class="fas fa-plus-circle" style="color:var(--gold)"/> Top-Up Packages</h2>
          <p class="section-sub">One-time purchases loaded from the EnejiStats public top-up catalogue.</p>
          <div class="topup-grid">
            ${activeTopups.map(t=>html`<div key=${t.id} class="topup-card"><div class="topup-name">${t.name}</div><div class="topup-price">${fmt(t.price)}</div><div class="topup-desc">${t.description}</div><button class="btn-topup" onClick=${()=>handleCheckout({...t},'topup')}>Buy Now</button></div>`)}
          </div>
        </div>
      </section>

      <section class="compare-section"><div class="container"><h2 class="section-title">Full Feature Comparison</h2><div class="compare-wrap"><table class="compare-table"><thead><tr><th>Feature</th><th>Player</th><th>Club</th><th>Scout</th><th>Agent</th></tr></thead><tbody>${COMPARE_ROWS.map((row,i)=>html`<tr key=${i}><td style="font-weight:600">${row.feature}</td><td><${CheckCell} val=${row.player}/></td><td><${CheckCell} val=${row.club}/></td><td><${CheckCell} val=${row.scout}/></td><td><${CheckCell} val=${row.agent}/></td></tr>`)}</tbody></table></div></div></section>

      <section class="faq-section"><div class="container"><h2 class="section-title">Pricing FAQ</h2><div class="faq-list">${FAQ_ITEMS.map((f,i)=>html`<div key=${i} class="faq-item"><button class=${'faq-q'+(openFaq===i?' open':'')} onClick=${()=>setOpenFaq(openFaq===i?null:i)}>${f.q}<i class=${'fas '+(openFaq===i?'fa-chevron-up':'fa-chevron-down')}/></button><div class=${'faq-a'+(openFaq===i?' open':'')}>${f.a}</div></div>`)}</div></div></section>
      <${Footer}/>
    </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
})();
