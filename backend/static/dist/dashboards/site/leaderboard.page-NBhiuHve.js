import{h as ye,p as me,a as Ae}from"./htm.module-ColuG08O.js";import{u as ke}from"./live-CWmC00by.js";(function(){const{h:J,render:Q}=me,{useState:l,useEffect:R,useMemo:Y,useRef:Z}=Ae,t=ye.bind(J),X=new Date().getFullYear();function F(){return t`<a href="/" style=${{textDecoration:"none",display:"inline-block",verticalAlign:"middle"}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`}function x(){const[a,s]=l(!1);return t`<header class="site-header">
      <div class="header-stripe"/>
      <div class="header-inner">
        <${F}/>
        <nav class="nav-desktop">
          <a href="/">Home</a><a href="/about">About</a><a href="/livescore">Livescore</a>
          <div class="dropdown">
            <a href="#">Stats Area <i class="fas fa-chevron-down" style="font-size:0.65rem"/></a>
            <div class="dropdown-menu"><a href="/browse">Browse</a></div>
          </div>
          <a href="/leaderboard" class="active">Leaderboard</a>
          <a href="/competitions">Competitions & Trials</a>
          <a href="/pricing">Pricing</a><a href="/contact">Contact</a>
          <a href="/register" class="btn-nav">Register / Sign In</a>
        </nav>
        <button class="hamburger" onClick=${()=>s(!0)}><span/><span/><span/></button>
      </div>
      <div class=${"mobile-nav"+(a?" open":"")}>
        <div class="mobile-nav-top"><${F}/><button class="close-btn" onClick=${()=>s(!1)}><i class="fas fa-times"/></button></div>
        <a href="/" onClick=${()=>s(!1)}>Home</a>
        <a href="/about" onClick=${()=>s(!1)}>About</a>
        <a href="/livescore" onClick=${()=>s(!1)}>Livescore</a>
        <a href="/browse" onClick=${()=>s(!1)}>Browse</a>
        <a href="/leaderboard" class="active" onClick=${()=>s(!1)}>Leaderboard</a>
        <a href="/competitions" onClick=${()=>s(!1)}>Competitions & Trials</a>
        <a href="/pricing" onClick=${()=>s(!1)}>Pricing</a>
        <a href="/contact" onClick=${()=>s(!1)}>Contact</a>
        <a href="/register" style="color:var(--gold);font-weight:700" onClick=${()=>s(!1)}>Register / Sign In</a>
      </div>
    </header>`}function ee(){return t`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${F}/>
          <p style="margin-top:0.75rem">Nigeria's trusted football data platform. Tracking talent with precision, integrity and reliability.</p>
        </div>
        <div class="footer-col">
          <h4>Quick Links</h4>
          <ul>
            <li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/livescore">Livescore</a></li>
            <li><a href="/pricing">Pricing</a></li><li><a href="/leaderboard">Leaderboard</a></li>
            <li><a href="/contact">Contact</a></li><li><a href="/register">Register</a></li>
          </ul>
        </div>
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
        <span>© ${X} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`}const ae=["All","Goalkeeper","Defender","Midfielder","Attacker"];function te({rank:a}){return t`<span class=${"rank-medal "+(a===1?"rank-1":a===2?"rank-2":a===3?"rank-3":"rank-other")}>${a}</span>`}function se({trend:a}){return a==="up"?t`<i class="fas fa-arrow-up trend-up" title="Moving up"/>`:a==="down"?t`<i class="fas fa-arrow-down trend-down" title="Moving down"/>`:t`<i class="fas fa-minus trend-same" title="No change"/>`}function le(){const[a,s]=l([]);return R(()=>{let u=!1;const g=new AbortController;return fetch("/api/public/countries",{credentials:"include",signal:g.signal}).then(i=>i.ok?i.json():Promise.reject(new Error("countries request failed"))).then(i=>{if(u)return;const y=Array.isArray(i)?i:i.countries||i.data||[];s(y.map(r=>({code:r.code||r.v||r.value||r.id,name:r.name||r.l||r.label||r.code||r.v||r.value||r.id,regionLabel:r.region_label||"State / Region",subregionLabel:r.subregion_label||"LGA / Local Area"})).filter(r=>r.code&&r.name))}).catch(i=>{i.name!=="AbortError"&&s([])}),()=>{u=!0,g.abort()}},[]),a}function ie(a){const[s,u]=l([]),[g,i]=l(!1),[y,r]=l("State / Region");return R(()=>{if(!a){u([]),r("State / Region");return}const m=new AbortController;return i(!0),fetch("/api/public/countries/"+encodeURIComponent(String(a).toUpperCase())+"/regions",{credentials:"include",signal:m.signal}).then(o=>o.ok?o.json():Promise.reject(new Error("regions request failed"))).then(o=>{const n=Array.isArray(o)?o:o.regions||[];u(n.map(c=>typeof c=="string"?c:(c==null?void 0:c.name)||(c==null?void 0:c.state)||(c==null?void 0:c.region)||"").filter(Boolean)),r(o.region_label||"State / Region")}).catch(o=>{o.name!=="AbortError"&&u([])}).finally(()=>{m.signal.aborted||i(!1)}),()=>m.abort()},[a]),[s,g,y]}function re(a,s){const[u,g]=l([]),[i,y]=l(!1),[r,m]=l("LGA / Local Area");return R(()=>{if(!a||!s){g([]),m("LGA / Local Area");return}const o=new AbortController;return y(!0),fetch("/api/public/countries/"+encodeURIComponent(String(a).toUpperCase())+"/regions/"+encodeURIComponent(s)+"/subregions",{credentials:"include",signal:o.signal}).then(n=>n.ok?n.json():Promise.reject(new Error("subregions request failed"))).then(n=>{const c=Array.isArray(n)?n:n.subregions||[];g(c.map(p=>typeof p=="string"?p:(p==null?void 0:p.name)||(p==null?void 0:p.lga)||(p==null?void 0:p.subregion)||"").filter(Boolean)),m(n.subregion_label||"LGA / Local Area")}).catch(n=>{n.name!=="AbortError"&&g([])}).finally(()=>{o.signal.aborted||y(!1)}),()=>o.abort()},[a,s]),[u,i,r]}function oe(){var K;const[a,s]=l("players"),[u,g]=l("all_time"),[i,y]=l("All"),[r,m]=l("All"),[o,n]=l([]),[c,p]=l([]),[b,N]=l(null),[B,H]=l(!0),[C,j]=l(1),[Ce,ne]=l(1),[A,ce]=l(""),[f,q]=l("All"),[k,G]=l("All"),de=le(),[pe,ue,fe]=ie(A),[ge,be,he]=re(A,f==="All"?"":f),[U,O]=l(""),[ve,$e]=l(0),T=10,E=ke(["leaderboard","stat_submissions","stat_submission_players","player_stats","players","clubs"],6e3),z=Z(E);R(()=>{const e=z.current!==E;z.current=E,(async()=>{e||H(!0);try{const v=new URLSearchParams({period:u,limit:50});A&&v.set("country",A),f!=="All"&&v.set("state",f),k!=="All"&&v.set("lga",k),i!=="All"&&v.set("position",i);const w=h=>fetch(h).then(L=>{if(!L.ok)throw new Error("HTTP "+L.status);return L.json()}),S=(h,L)=>Array.isArray(h)?h:h&&Array.isArray(h.data)?h.data:h&&Array.isArray(h[L])?h[L]:[],[$,_,I]=await Promise.allSettled([w("/api/public/leaderboard/players?"+v),w("/api/public/leaderboard/clubs?"+v),w("/api/public/leaderboard/spotlight")]);if(e&&($.status==="rejected"||_.status==="rejected"))return;$.status==="fulfilled"?(n(S($.value,"players")),ne($.value&&$.value.pages||1)):n([]),p(_.status==="fulfilled"?S(_.value,"clubs"):[]);const P=I.status==="fulfilled"?I.value&&I.value.player||I.value:null;N(P&&typeof P=="object"&&(P.id||P.name)?P:null),O($.status==="rejected"||_.status==="rejected"?"The leaderboard could not be loaded. Check your connection and try again.":"")}catch{if(e)return;n([]),p([]),N(null),O("The leaderboard could not be loaded. Check your connection and try again.")}finally{H(!1)}})()},[u,i,A,f,k,ve,E]);const D=a==="players"?o:c,V=Y(()=>{let e=D;return a==="players"&&i!=="All"&&(e=e.filter(d=>d.position===i)),f!=="All"&&(e=e.filter(d=>d.state===f)),k!=="All"&&(e=e.filter(d=>d.lga===k)),e},[D,a,i,f,k]),W=V.slice((C-1)*T,C*T),M=Math.max(1,Math.ceil(V.length/T));return R(()=>j(1),[a,i,A,f,k,u]),t`<div>
      <${x}/>
      <section class="hero">
        <h1><i class="fas fa-trophy" style="color:var(--gold)"/> Live Leaderboard</h1>
        <p>Real-time rankings based on verified match data — updated after every approved report</p>
        <span class="live-badge">Live Rankings</span>
      </section>
      ${U&&t`<div role="alert" style="max-width:1100px;margin:1rem auto 0;padding:0.85rem 1rem;border:1px solid rgba(248,113,113,.45);background:rgba(127,29,29,.35);color:#fecaca;border-radius:10px;display:flex;gap:0.75rem;align-items:center;justify-content:space-between;flex-wrap:wrap">
        <span><i class="fas fa-triangle-exclamation"/> ${U}</span>
        <button type="button" class="btn-gold" style="padding:0.4rem 0.9rem" onClick=${()=>$e(e=>e+1)}>Try again</button>
      </div>`}

      <div class="filter-bar">
        <div class="filters-inner">
          <select class="filter-select" value=${u} onChange=${e=>{g(e.target.value)}}>
            <option value="all_time">All Time</option>
            <option value="monthly">This Month</option>
            <option value="weekly">This Week</option>
          </select>
          <select class="filter-select" value=${A} onChange=${e=>{ce(e.target.value),q("All"),G("All")}}>
            <option value="">All Countries</option>${de.map(e=>t`<option key=${e.code} value=${String(e.code).toUpperCase()}>${e.name}</option>`)}
          </select>
          <select class="filter-select" value=${f} disabled=${!A||ue} onChange=${e=>{q(e.target.value),G("All")}}>
            ${["All",...pe].map(e=>t`<option key=${e} value=${e}>${e==="All"?"All "+fe+"s":e}</option>`)}
          </select>
          <select class="filter-select" value=${k} disabled=${!f||f==="All"||be} onChange=${e=>G(e.target.value)}>
            ${["All",...ge].map(e=>t`<option key=${e} value=${e}>${e==="All"?"All "+he+"s":e}</option>`)}
          </select>
          ${a==="players"&&t`<select class="filter-select" value=${i} onChange=${e=>y(e.target.value)}>
            ${ae.map(e=>t`<option key=${e} value=${e}>${e==="All"?"All Positions":e}</option>`)}
          </select>`}
          <select class="filter-select" value=${r} onChange=${e=>m(e.target.value)}>
            <option value="All">All Competitions</option>
            <option value="npfl">NPFL</option>
            <option value="nwfl">NWFL</option>
            <option value="nfl">NLO</option>
          </select>
        </div>
      </div>

      <div class="content-area">
        <!-- SPOTLIGHT -->
        ${b&&t`<div class="spotlight-card">
          <div class="sp-avatar">${(b.name||"?")[0]}</div>
          <div style="flex:1;min-width:0">
            <div class="spotlight-badge"><i class="fas fa-star"/> Spotlight Player</div>
            <div class="spotlight-name">${b.name}</div>
            <div class="spotlight-meta">${b.position||""} · ${b.club||""} · ${b.state||""}</div>
            <div class="spotlight-stats">
              <div class="sp-stat"><div class="sp-stat-val">${b.rating||"—"}</div><div class="sp-stat-label">Rating</div></div>
              <div class="sp-stat"><div class="sp-stat-val">${(K=b.goals)!=null?K:"—"}</div><div class="sp-stat-label">Goals</div></div>
              <div class="sp-stat"><div class="sp-stat-val">${b.matches||"—"}</div><div class="sp-stat-label">Matches</div></div>
            </div>
          </div>
          <a href=${"/players/"+encodeURIComponent(b.id)} style="background:var(--gold);color:#0f172a;padding:0.6rem 1.2rem;border-radius:8px;font-weight:700;font-size:0.85rem;align-self:flex-start;white-space:nowrap">
            View Profile
          </a>
        </div>`}

        <div class="tab-bar">
          <button class=${"tab-btn"+(a==="players"?" active":"")} onClick=${()=>s("players")}>
            <i class="fas fa-user"/> Players
          </button>
          <button class=${"tab-btn"+(a==="clubs"?" active":"")} onClick=${()=>s("clubs")}>
            <i class="fas fa-shield-halved"/> Clubs
          </button>
        </div>

        ${B?t`<div class="lb-table-wrap">
          <table class="lb-table"><thead><tr><th>Rank</th><th>Name</th><th>State</th><th>Rating/Pts</th></tr></thead>
          <tbody>${Array(10).fill(0).map((e,d)=>t`<tr key=${d}><td colspan="4"><div class="skeleton" style="height:28px;margin:4px 0"/></td></tr>`)}</tbody></table>
        </div>`:t`
        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead>
              <tr>
                <th style="width:60px">Rank</th>
                <th>${a==="players"?"Player":"Club"}</th>
                <th>${a==="players"?"Position":"State"}</th>
                ${a==="players"?t`<th>Goals</th><th>Assists</th><th>Matches</th>`:t`<th>Wins</th><th>GF</th><th>Squad</th>`}
                <th>${a==="players"?"Rating":"Points"}</th>
                <th>Trend</th>
                <th/>
              </tr>
            </thead>
            <tbody>
              ${W.map((e,d)=>{var S,$;const v=(C-1)*T+d+1,w=a==="players"?"/players/"+encodeURIComponent(e.id):"/clubs/"+encodeURIComponent(e.id);return t`<tr key=${e.id} onClick=${()=>window.location.href=w}>
                  <td><${te} rank=${e.rank||v}/></td>
                  <td>
                    <div class="player-cell">
                      <div class="player-avatar">${(e.name||"?")[0]}</div>
                      <div>
                        <div class="player-name">
                          ${e.name}
                          ${e.verified&&t`<i class="fas fa-circle-check verified-tick"/>`}
                        </div>
                        <div class="player-sub">${a==="players"?e.club:e.state}</div>
                      </div>
                    </div>
                  </td>
                  <td style="color:var(--muted)">${a==="players"?e.position:e.state}</td>
                  ${a==="players"?t`<td>${(S=e.goals)!=null?S:"—"}</td><td>${($=e.assists)!=null?$:"—"}</td><td>${e.matches||"—"}</td>`:t`<td>${e.wins||"—"}</td><td>${e.goals_for||"—"}</td><td>${e.squad_size||"—"}</td>`}
                  <td><span class="rating-pill">${a==="players"?e.rating:e.points}</span></td>
                  <td><${se} trend=${e.trend||"same"}/></td>
                  <td><a href=${w} class="view-link">View →</a></td>
                </tr>`})}
              ${W.length===0&&t`<tr><td colspan="9" style="text-align:center;padding:2.5rem 1rem;color:var(--muted);cursor:default">
                <i class="fas fa-ranking-star" style="font-size:1.6rem;display:block;margin-bottom:0.6rem;color:var(--gold)"/>
                ${U?"Rankings are unavailable right now.":"No "+(a==="players"?"players":"clubs")+" are ranked for these filters yet."}
              </td></tr>`}
            </tbody>
          </table>
        </div>`}

        ${!B&&M>1&&t`<div class="pagination">
          <button class="page-btn" disabled=${C===1} onClick=${()=>j(e=>e-1)}><i class="fas fa-chevron-left"/></button>
          ${Array.from({length:M},(e,d)=>t`<button key=${d+1} class=${"page-btn"+(C===d+1?" active":"")} onClick=${()=>j(d+1)}>${d+1}</button>`)}
          <button class="page-btn" disabled=${C===M} onClick=${()=>j(e=>e+1)}><i class="fas fa-chevron-right"/></button>
        </div>`}

        <div class="cta-banner">
          <h2>Get on the Leaderboard</h2>
          <p>Register as a player or club and request verified match stats to start climbing the rankings.</p>
          <a href="/register" class="btn-gold"><i class="fas fa-user-plus"/> Register Free</a>
        </div>
      </div>
      <${ee}/>
    </div>`}Q(t`<${oe}/>`,document.getElementById("app"))})();
