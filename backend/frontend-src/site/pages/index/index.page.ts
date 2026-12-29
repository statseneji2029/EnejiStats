// @ts-nocheck
/**
 * EnejiStats — Home page.
 *
 * Moved from the inline script of templates/index.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './index.css';
import { useLiveVersion } from '../../lib/live';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useRef,useCallback}=preactHooks;
  const html=htm.bind(h);
  const year=new Date().getFullYear();
  const fmt=n=>'₦'+Number(n).toLocaleString('en-NG',{maximumFractionDigits:0});

  /* ── SHARED COMPONENTS ── */
  function Logo(){
    return html`<a href="/" style=${{textDecoration:'none',display:'inline-block',verticalAlign:'middle'}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`;
  }

  function Header(){
  const [open,setOpen]=useState(false);

  return html`
    <header class="site-header">
      <div class="header-stripe"></div>

      <div class="header-inner">

        <${Logo}/>

        <nav class="nav-desktop">

          <a href="/" class="active">Home</a>

          <a href="/about">About</a>
          <a href="/livescore">Livescore</a>

          <div class="dropdown">

            <button
              type="button"
              class="dropdown-toggle"
              aria-haspopup="true"
              aria-expanded="false">

              Stats Area
              <i class="fas fa-chevron-down" style="font-size:.65rem"></i>

            </button>

            <div class="dropdown-menu">
              <a href="/browse">Browse</a>
            </div>

          </div>

          <a href="/leaderboard">Leaderboard</a>

          <a href="/competitions">
            Competitions & Trials
          </a>

          <a href="/pricing">Pricing</a>

          <a href="/contact">Contact</a>

          <a href="/register" class="btn-nav">
            Register / Sign In
          </a>

        </nav>

        <button
          class="hamburger"
          onClick=${()=>setOpen(true)}
          aria-label="Open menu">

          <span></span>
          <span></span>
          <span></span>

        </button>

      </div>

      <div class=${'mobile-nav'+(open?' open':'')}>

        <div class="mobile-nav-top">

          <${Logo}/>

          <button
            class="close-btn"
            onClick=${()=>setOpen(false)}
            aria-label="Close">

            <i class="fas fa-times"></i>

          </button>

        </div>

        <a href="/" class="active" onClick=${()=>setOpen(false)}>
          Home
        </a>

        <a href="/about" onClick=${()=>setOpen(false)}>
          About
        </a>
        <a href="/livescore" onClick=${()=>setOpen(false)}>
          Livescore
        </a>

        <a href="/browse" onClick=${()=>setOpen(false)}>
          Browse
        </a>

        <a href="/leaderboard" onClick=${()=>setOpen(false)}>
          Leaderboard
        </a>

        <a href="/competitions" onClick=${()=>setOpen(false)}>
          Competitions & Trials
        </a>

        <a href="/pricing" onClick=${()=>setOpen(false)}>
          Pricing
        </a>

        <a href="/contact" onClick=${()=>setOpen(false)}>
          Contact
        </a>

        <a
          href="/register"
          style="color:var(--gold);font-weight:700"
          onClick=${()=>setOpen(false)}>

          Register / Sign In

        </a>

      </div>

    </header>
  `;
}

  function Footer(){
    return html`
      <footer class="site-footer">
        <div class="footer-grid">
          <div class="footer-col">
            <${Logo}/>
            <p style="margin-top:0.75rem">Nigeria's trusted football data platform. We connect talent with opportunity through precision, integrity and reliability.</p>
            <p class="tagline-footer">"Tracking talent with precision, integrity and reliability."</p>
            <div class="social-row">
              <a href="#" aria-label="Twitter/X"><i class="fab fa-x-twitter"/></a>
              <a href="#" aria-label="Facebook"><i class="fab fa-facebook-f"/></a>
              <a href="#" aria-label="Instagram"><i class="fab fa-instagram"/></a>
              <a href="#" aria-label="LinkedIn"><i class="fab fa-linkedin-in"/></a>
              <a href="#" aria-label="YouTube"><i class="fab fa-youtube"/></a>
            </div>
          </div>
          <div class="footer-col">
            <h4>Quick Links</h4>
            <ul>
              <li><a href="/">Home</a></li>
              <li><a href="/about">About</a></li>
              <li><a href="/livescore">Livescore</a></li>
              <li><a href="/pricing">Pricing</a></li>
              <li><a href="/leaderboard">Leaderboard</a></li>
              <li><a href="/contact">Contact</a></li>
              <li><a href="/register">Register</a></li>
            </ul>
          </div>
          <div class="footer-col">
            <h4>For Users</h4>
            <ul>
              <li><a href="/browse">Player Stats</a></li>
              <li><a href="/browse?type=clubs">Club Stats</a></li>
              <li><a href="/register?role=dco">Become a Data Scout</a></li>
              <li><a href="/register?role=scout">Become a Scout</a></li>
              <li><a href="/register?role=agent">Agent Programme</a></li>
            </ul>
          </div>
          <div class="footer-col">
            <h4>Connect</h4>
            <ul>
              <li><a href="mailto:enejistats@gmail.com"><i class="fas fa-envelope" style="width:16px"/> enejistats@gmail.com</a></li>
              <li><span style="color:var(--muted)"><i class="fas fa-location-dot" style="width:16px"/> Lagos, Nigeria</span></li>
              <li><span style="color:var(--muted)">Mon–Fri · 9am–6pm WAT</span></li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span>© ${year} EnejiStats. All rights reserved.</span>
          <span>
            <a href="/terms-privacy">Terms</a> ·
            <a href="/privacy-terms">Privacy</a> ·
            <a href="/cookies">Cookies</a>
          </span>
        </div>
      </footer>`;
  }

  /* ── COUNTER ── */
  function Counter({target,label}){
    const [count,setCount]=useState(0);
    const ref=useRef();
    useEffect(()=>{
      const obs=new IntersectionObserver(([e])=>{
        if(e.isIntersecting){
          let start=null;
          const dur=1600;
          const tick=ts=>{
            if(!start)start=ts;
            const p=Math.min((ts-start)/dur,1);
            setCount(Math.floor(p*target));
            if(p<1)requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          obs.unobserve(e.target);
        }
      },{threshold:0.4});
      if(ref.current)obs.observe(ref.current);
      return()=>obs.disconnect();
    },[target]);
    return html`<div ref=${ref}>
      <div class="num-val">${count.toLocaleString()}+</div>
      <div class="num-label">${label}</div>
    </div>`;
  }

  /* ── NUMBERS BAND ── */
  function NumbersBand(){
    const [stats,setStats]=useState(null);
    const [active,setActive]=useState(0);
    const timer=useRef(null);
    // Live: the counters follow new registrations and tracked matches without a page reload.
    const live=useLiveVersion(['players','clubs','venues','matches','stat_submissions'],8000);
    useEffect(()=>{
      fetch('/api/public/stats')
        .then(r=>{if(!r.ok)throw new Error('Unable to load platform metrics');return r.json()})
        .then(setStats)
        .catch(()=>setStats(s=>s||{players:0,clubs:0,venues:0,matches:0,data_scouts:0}));
    },[live]);
    const metrics=stats?[
      {key:'players',label:'Players Registered',icon:'fa-futbol'},
      {key:'clubs',label:'Clubs Registered',icon:'fa-shield-halved'},
      {key:'venues',label:'Venues Covered',icon:'fa-location-dot'},
      {key:'data_scouts',label:'Data-Scouts Available',icon:'fa-binoculars'},
      {key:'matches',label:'Matches Tracked',icon:'fa-chart-line'}
    ]:[];
    const next=useCallback(()=>setActive(i=>(i+1)%5),[]);
    const prev=useCallback(()=>setActive(i=>(i+4)%5),[]);
    useEffect(()=>{
      if(!stats)return;
      timer.current=setInterval(next,5000);
      return()=>clearInterval(timer.current);
    },[stats,next]);
    if(!stats)return html`<div class="numbers-band"><div class="container numbers-grid">
      <div class="skeleton" style="height:90px;width:70%;border-radius:var(--radius)"/>
    </div></div>`;
    return html`<section class="numbers-band">
      <div class="container numbers-grid">
        <div class="metrics-carousel" aria-label="Platform metrics">
          <button class="metric-arrow prev" onClick=${prev} aria-label="Previous metric"><i class="fas fa-chevron-left"/></button>
          ${metrics.map((metric,i)=>html`<div key=${metric.key} class=${'metric-slide'+(active===i?' active':'')} aria-hidden=${active!==i}>
            <div class="metric-icon"><i class=${'fas '+metric.icon}/></div>
            <div class="metric-copy"><${Counter} target=${Number(stats[metric.key])||0} label=${metric.label}/></div>
          </div>`)}
          <button class="metric-arrow next" onClick=${next} aria-label="Next metric"><i class="fas fa-chevron-right"/></button>
          <div class="metric-dots">${metrics.map((metric,i)=>html`<button key=${metric.key} class=${'metric-dot'+(active===i?' active':'')} onClick=${()=>setActive(i)} aria-label=${'Show '+metric.label}/>`)} </div>
        </div>
      </div>
    </section>`;
  }

  /* ── LEADERBOARD TEASER ── */
  function LeaderboardTeaser(){
    const [data,setData]=useState(null);
    // Live: the top five follow approved statistics without a page reload.
    const live=useLiveVersion(['leaderboard','stat_submissions','stat_submission_players','player_stats','players','clubs'],8000);
    useEffect(()=>{
      fetch('/api/public/leaderboard?limit=5',{headers:{Accept:'application/json'}})
        .then(async r=>{
          const body=await r.json().catch(()=>null);
          if(!r.ok)throw new Error(body?.detail||'Unable to load leaderboard');
          return body||{players:[],clubs:[]};
        })
        .then(d=>setData({players:Array.isArray(d.players)?d.players:[],clubs:Array.isArray(d.clubs)?d.clubs:[]}))
        .catch(()=>setData(d=>d||{players:[],clubs:[]}));
    },[live]);
    return html`<section class="section">
      <div class="container">
        <h2 class="section-title">Latest from the Leaderboard</h2>
        <p class="section-sub">Live rankings updated after every verified match report</p>
        <div class="teaser-grid">
          <div class="mini-card">
            <div class="mini-card-head"><i class="fas fa-user"/> Top Players</div>
            <table class="mini-table">
              <thead><tr><th>Rank</th><th>Player</th><th>Club</th><th>Rating</th></tr></thead>
              <tbody>
                ${data?data.players.map(p=>html`<tr key=${p.rank}>
                  <td><span class="rank-badge">${p.rank}</span></td>
                  <td><strong>${p.name}</strong></td>
                  <td style="color:var(--muted);font-size:0.85rem">${p.club}</td>
                  <td style="color:var(--gold);font-weight:700">${p.rating}</td>
                </tr>`):Array(5).fill(0).map((_,i)=>html`<tr key=${i}><td colspan="4"><div class="skeleton" style="height:24px"/></td></tr>`)}
              </tbody>
            </table>
          </div>
          <div class="mini-card">
            <div class="mini-card-head"><i class="fas fa-shield-halved"/> Top Clubs</div>
            <table class="mini-table">
              <thead><tr><th>Rank</th><th>Club</th><th>State</th><th>Pts</th></tr></thead>
              <tbody>
                ${data?data.clubs.map(c=>html`<tr key=${c.rank}>
                  <td><span class="rank-badge">${c.rank}</span></td>
                  <td><strong>${c.name}</strong></td>
                  <td style="color:var(--muted);font-size:0.85rem">${c.state}</td>
                  <td style="font-weight:700">${c.points}</td>
                </tr>`):Array(5).fill(0).map((_,i)=>html`<tr key=${i}><td colspan="4"><div class="skeleton" style="height:24px"/></td></tr>`)}
              </tbody>
            </table>
          </div>
        </div>
        <div style="text-align:center;margin-top:2rem">
          <a href="/leaderboard" class="btn btn-gold">View Full Leaderboard <i class="fas fa-arrow-right"/></a>
        </div>
      </div>
    </section>`;
  }

  /* ── PRICING TEASER ── */
  function PricingTeaser(){
    const [plans,setPlans]=useState(null);
    const [error,setError]=useState('');

    useEffect(()=>{
      let cancelled=false;
      const country=(new URLSearchParams(window.location.search).get('country')||'NG').toUpperCase().slice(0,2);
      fetch('/api/config/pricing?country='+encodeURIComponent(country),{headers:{Accept:'application/json'}})
        .then(async r=>{
          const body=await r.json().catch(()=>null);
          if(!r.ok)throw new Error(body?.detail||'Unable to load pricing');
          return body;
        })
        .then(d=>{
          if(cancelled)return;
          const subscriptions=d?.subscription_plans||{};
          const preferredRoles=['player','club','agent'];
          const cards=[];

          preferredRoles.forEach(role=>{
            const rolePlans=subscriptions[role];
            let level='';
            let list=rolePlans;
            if(role==='player'||role==='club'){
              level='professional';
              list=rolePlans?.[level]||{};
            }
            const arr=Array.isArray(list)?list:Object.values(list||{});
            const monthly=arr.find(x=>String(x?.key||'').toLowerCase()==='monthly')||arr[0];
            if(monthly){
              cards.push({
                name:role.charAt(0).toUpperCase()+role.slice(1)+(level?' · Professional':''),
                price:Number(monthly.amount??monthly.price??0),
                features:[
                  'Monthly subscription',
                  monthly.discount||'Flexible subscription options',
                  role==='player'||role==='club'?'Level-based pricing':'Role-based pricing',
                  'View full pricing and token packages'
                ]
              });
            }
          });

          if(!cards.length)throw new Error('No public pricing plans are currently available');
          setPlans(cards);
          setError('');
        })
        .catch(err=>{
          if(cancelled)return;
          setPlans([]);
          setError(err?.message||'Unable to load pricing');
        });
      return()=>{cancelled=true};
    },[]);

    return html`<section class="section section-light">
      <div class="container">
        <h2 class="section-title">Simple, Transparent Pricing</h2>
        <p class="section-sub">Choose the plan that fits your role. Pay monthly, quarterly, or yearly.</p>
        <div class="pricing-grid">
          ${plans===null?Array(3).fill(0).map((_,i)=>html`<div key=${i} class="skeleton" style="height:280px;border-radius:var(--radius)"/>`):
            plans.length?plans.map((p,i)=>html`<div key=${i} class="plan-card">
              <div class="plan-name">${p.name}</div>
              <div class="plan-price">${p.price>0?fmt(p.price):'Unavailable'}${p.price>0?html`<span>/mo</span>`:''}</div>
              <div style="margin:1rem 0">
                ${(p.features||[]).map((f,j)=>html`<div key=${j} class="plan-feature"><i class="fas fa-check"/><span>${f}</span></div>`)}
              </div>
              <a href="/pricing" class="btn btn-gold" style="width:100%;justify-content:center">View Plan</a>
            </div>`):html`<div style="grid-column:1/-1;text-align:center;padding:2rem;color:var(--muted)">
              <i class="fas fa-circle-exclamation" style="font-size:1.5rem;margin-bottom:.6rem"/>
              <div>${error||'Pricing is temporarily unavailable.'}</div>
              <a href="/pricing" style="display:inline-block;margin-top:1rem;color:var(--gold);font-weight:600">Open Pricing →</a>
            </div>`}
        </div>
        <div style="text-align:center;margin-top:2rem">
          <a href="/pricing" style="color:var(--gold);font-weight:600">See all plans and token packages →</a>
        </div>
      </div>
    </section>`;
  }

  /* ── APP ── */
  function App(){
    return html`
      <div>
        <${Header}/>

        <!-- HERO -->
        <section class="hero">
          <div class="hero-content">
            <h1>Nigeria's Trusted<br/><span class="gold">Football Data</span> Platform</h1>
            <p class="hero-tag">Tracking talent with precision, integrity and reliability</p>
            <div class="hero-ctas">
              <a href="/register" class="btn btn-gold"><i class="fas fa-user-plus"/> Register Free</a>
              <a href="/browse" class="btn btn-outline-white"><i class="fas fa-search"/> Browse Players</a>
            </div>
          </div>
        </section>

        <!-- TRUST STRIP -->
        <div class="trust-strip">
          <div style="overflow:hidden">
            <div class="trust-inner">
              ${['Players Registered','Clubs Onboarded','Matches Tracked','Data Scouts Active','Verified Reports','Nigerian States Covered'].concat(['Players Registered','Clubs Onboarded','Matches Tracked','Data Scouts Active','Verified Reports','Nigerian States Covered']).map((t,i)=>html`
                <span key=${i} class="trust-item"><i class="fas fa-check-circle"/> ${t}</span>
              `)}
            </div>
          </div>
        </div>

        <!-- NUMBERS BAND -->
        <${NumbersBand}/>

        <!-- WHO WE SERVE -->
        <section class="section section-light">
          <div class="container">
            <h2 class="section-title">Built for Every Stakeholder</h2>
            <p class="section-sub">From grassroots players to professional clubs — EnejiStats has you covered.</p>
            <div class="roles-grid">
              ${[
                {icon:'fa-futbol',name:'Players',desc:'Track your performance, showcase your stats to scouts and clubs, and build your verified profile.',href:'/register?role=player'},
                {icon:'fa-shield-halved',name:'Clubs',desc:'Monitor squad performance, request verified match stats, and find new talent through our network.',href:'/register?role=club'},
                {icon:'fa-binoculars',name:'Scouts',desc:'Access verified player data, compare performances, and find the next African football star.',href:'/register?role=scout'},
                {icon:'fa-handshake',name:'Agents',desc:'Manage your player portfolio, track their performance, and connect with clubs looking for talent.',href:'/register?role=agent'},
              ].map((r,i)=>html`<div key=${i} class="role-card" onClick=${()=>window.location.href=r.href}>
                <div class="role-icon"><i class=${'fas '+r.icon}/></div>
                <div class="role-name">${r.name}</div>
                <div class="role-desc">${r.desc}</div>
                <span class="learn-more">Learn more →</span>
              </div>`)}
            </div>
          </div>
        </section>

        <!-- HOW IT WORKS -->
        <section class="section">
          <div class="container">
            <h2 class="section-title">How EnejiStats Works</h2>
            <p class="section-sub">Four simple steps to verified football data</p>
            <div class="steps-grid">
              ${[
                {n:1,title:'Register',desc:'Create your free account and choose your role — player, club, scout, or agent.'},
                {n:2,title:'Request Stats',desc:'Submit a match stats request and our verified Data Collection Officers gather the data.'},
                {n:3,title:'Verify',desc:'Our supervisors review and approve all submitted data for 100% accuracy.'},
                {n:4,title:'Showcase',desc:'Your verified stats appear on your public profile and the live leaderboard.'},
              ].map(s=>html`<div key=${s.n} class="step">
                <div class="step-num">${s.n}</div>
                <h3>${s.title}</h3>
                <p>${s.desc}</p>
              </div>`)}
            </div>
          </div>
        </section>

        <!-- LEADERBOARD TEASER -->
        <div style="background:rgba(255,255,255,0.02)">
          <${LeaderboardTeaser}/>
        </div>

        <!-- PRICING TEASER -->
        <${PricingTeaser}/>

        <!-- TESTIMONIALS -->
        <section class="section">
          <div class="container">
            <h2 class="section-title">What Our Users Say</h2>
            <div class="testimonials-grid">
              ${[
                {q:'EnejiStats transformed how we scout talent. The data is verified and reliable — exactly what we need.',name:'Coach Emmanuel',role:'Head Coach, Enyimba FC'},
                {q:'As a player, having verified stats on my profile opened doors I never thought possible. Scouts reached out within weeks.',name:'Emeka Okafor',role:'Striker, Shooting Stars'},
                {q:'The leaderboard keeps me motivated every week. Real data, real rankings — this is what Nigerian football needed.',name:'Taiwo Adesanya',role:'Midfielder, NPFL'},
              ].map((t,i)=>html`<div key=${i} class="testimonial-card">
                <div class="testimonial-quote">"${t.q}"</div>
                <div class="testimonial-user">
                  <div class="user-avatar">${t.name[0]}</div>
                  <div>
                    <div class="user-name">${t.name}</div>
                    <div class="user-role">${t.role}</div>
                  </div>
                </div>
              </div>`)}
            </div>
          </div>
        </section>

        <!-- CTA BANNER -->
        <div class="container">
          <div class="cta-banner">
            <h2>Ready to Track Your Football Journey?</h2>
            <p>Join thousands of players, clubs, scouts and agents on Nigeria's trusted football data platform.</p>
            <a href="/register" class="btn btn-gold"><i class="fas fa-user-plus"/> Get Started Free</a>
          </div>
        </div>

        <${Footer}/>
      </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
})();
