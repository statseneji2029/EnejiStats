import{h as ve,p as pe,a as be}from"./htm.module-ColuG08O.js";import{u as me}from"./live-CWmC00by.js";(function(){const{h:V,render:H}=pe,{useState:g,useEffect:C,useCallback:M,useRef:S}=be,s=ve.bind(V),Y=new Date().getFullYear();function I(){return s`<a href="/" style=${{textDecoration:"none",display:"inline-block",verticalAlign:"middle"}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`}function J(){const[a,t]=g(!1);return s`
      <header class="site-header">
        <div class="header-stripe"/>
        <div class="header-inner">
          <${I}/>
          <nav class="nav-desktop">
            <a href="/">Home</a><a href="/about">About</a><a href="/livescore">Livescore</a>
            <div class="dropdown">
              <a href="#" class="active">Stats Area <i class="fas fa-chevron-down" style="font-size:0.65rem"/></a>
              <div class="dropdown-menu">
                <a href="/browse">Browse</a>
              </div>
            </div>
            <a href="/leaderboard">Leaderboard</a>
            <a href="/competitions">Competitions & Trials</a>
            <a href="/pricing">Pricing</a>
            <a href="/contact">Contact</a>
            <a href="/register" class="btn-nav">Register / Sign In</a>
          </nav>
          <button class="hamburger" onClick=${()=>t(!0)}><span/><span/><span/></button>
        </div>
        <div class=${"mobile-nav"+(a?" open":"")}>
          <div class="mobile-nav-top">
            <${I}/><button class="close-btn" onClick=${()=>t(!1)}><i class="fas fa-times"/></button>
          </div>
          <a href="/" onClick=${()=>t(!1)}>Home</a>
          <a href="/about" onClick=${()=>t(!1)}>About</a>
          <a href="/livescore" onClick=${()=>t(!1)}>Livescore</a>
          <a href="/browse" class="active" onClick=${()=>t(!1)}>Browse</a>
          <a href="/leaderboard" onClick=${()=>t(!1)}>Leaderboard</a>
          <a href="/competitions" onClick=${()=>t(!1)}>Competitions & Trials</a>
          <a href="/pricing" onClick=${()=>t(!1)}>Pricing</a>
          <a href="/contact" onClick=${()=>t(!1)}>Contact</a>
          <a href="/register" style="color:var(--gold);font-weight:700" onClick=${()=>t(!1)}>Register / Sign In</a>
        </div>
      </header>`}function Q(){return s`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${I}/>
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
        <div class="footer-col">
          <h4>For Users</h4>
          <ul>
            <li><a href="/browse">Player Stats</a></li><li><a href="/browse?type=clubs">Club Stats</a></li>
            <li><a href="/register?role=dco">Become a Data Scout</a></li>
            <li><a href="/register?role=scout">Become a Scout</a></li>
            <li><a href="/register?role=agent">Agent Programme</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Connect</h4>
          <ul>
            <li><a href="mailto:enejistats@gmail.com"><i class="fas fa-envelope" style="width:16px"/> enejistats@gmail.com</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${Y} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`}const W={nigeria:"ng",ghana:"gh",senegal:"sn",cameroon:"cm",kenya:"ke",egypt:"eg",morocco:"ma",algeria:"dz",tunisia:"tn","south africa":"za",zambia:"zm",zimbabwe:"zw",uganda:"ug",tanzania:"tz",rwanda:"rw",mali:"ml",benin:"bj",togo:"tg","ivory coast":"ci","côte d'ivoire":"ci","burkina faso":"bf",guinea:"gn","sierra leone":"sl",liberia:"lr",gambia:"gm",ethiopia:"et",sudan:"sd",angola:"ao",mozambique:"mz",congo:"cg","democratic republic of the congo":"cd",brazil:"br",england:"gb",france:"fr",germany:"de",spain:"es",portugal:"pt"};function j(a){const t=a.countryCode||a.country_code;if(t)return String(t).toLowerCase();const n=(a.nationality||a.country||"").toLowerCase().trim();return W[n]||""}function k(a){return a==null||a===""?0:a}function K(a){const t=a.stats||a.statistics||{},n=(a.position||"").toLowerCase(),i=(...f)=>{for(const r of f)if(t[r]!==void 0)return t[r];return 0};let l;return n.includes("forward")||n.includes("attacker")||n.includes("striker")?l=[["Goals",i("goals")],["Assists",i("assists")],["On target",i("shots_on_target","shotsOnTarget")],["Off target",i("shots_off_target","shotsOffTarget")]]:n.includes("midfield")?l=[["Assists",i("assists")],["Short pass",`${k(i("successful_short_passes","successfulShortPasses"))}/${k(i("unsuccessful_short_passes","unsuccessfulShortPasses"))}`],["Long pass",`${k(i("successful_long_passes","successfulLongPasses"))}/${k(i("unsuccessful_long_passes","unsuccessfulLongPasses"))}`],["Crosses",i("successful_crosses","successfulCrosses")]]:n.includes("defend")?l=[["Tackles",`${k(i("tackles_won","tacklesWon"))}/${k(i("tackles_lost","tacklesLost"))}`],["Interceptions",i("interceptions")],["Clearances",i("clearances")],["Yellow cards",i("yellow_cards","yellowCards")]]:n.includes("keeper")||n.includes("goal")?l=[["Saves",i("saves")],["Clean sheets",i("clean_sheets","cleanSheets")],["Conceded",i("goals_conceded","goalsConceded")],["Penalty saves",i("penalty_saves","penaltySaves")]]:l=[["Matches",i("matches")]],s`${l.map(([f,r])=>s`<span class="player-stat"><strong>${f}:</strong> ${r}</span>`)}`}function X({player:a}){const t=a.name||a.fullName||"Unknown Player",n=a.player_id||a.user_id||a.id||a._id,i=a.photo_url||a.photo||"",l=a.club||a.current_club||a.currentClub||"Free Agent",f=a.nationality||a.country||"—",r=j(a),m=t.split(" ").map(c=>c[0]).join("").slice(0,2).toUpperCase();return s`<a href=${"/players/"+encodeURIComponent(n)} class="card player-card">
      <div class="card-body">
        <div class="card-top">
           <div class="card-avatar player-photo">
            ${i?s`<img src=${i} alt=${t} onError=${c=>{c.target.style.display="none"}}/>`:m}
          </div>
        </div>
        <div class="card-name">
          ${t}
          ${a.verified&&s`<i class="fas fa-circle-check verified-tick" title="Verified"/>`}
        </div>
        <div class="card-meta"><i class="fas fa-user-tag"/> ${a.position||"—"}${a.age?" · "+a.age+" yrs":a.age_range?" · Age "+a.age_range:""}</div>
        <div class="card-meta"><i class="fas fa-shield-halved"/> ${l}</div>
        <div class="card-meta">
          ${r&&s`<img class="country-flag" src=${"https://flagcdn.com/16x12/"+r+".png"} alt=${f+" flag"} onError=${c=>c.target.style.display="none"}/>`}${f}
        </div>
        <div class="player-stats-preview">${K(a)}</div>
      </div>
      <div class="card-footer-row">
        <span>View Profile</span>
        <i class="fas fa-arrow-right"/>
      </div>
    </a>`}function Z({club:a}){var p,d,b,$;const t=a.name||a.club_name||"Unknown Club",n=a.id||a._id,i=a.badge_url||a.badge||a.logo_url||a.logo,l=a.country||a.nationality||"",f=j({country:l}),r=[a.city,a.state||a.region,a.lga||a.local_area].filter(Boolean).join(", ")||"—",m=($=(b=(d=(p=a.squad_size)!=null?p:a.squadSize)!=null?d:a.player_count)!=null?b:a.players_count)!=null?$:0,c=t[0].toUpperCase();return s`<a href=${"/clubs/"+encodeURIComponent(n)} class="card">
      <div class="card-body">
        <div class="card-top">
          <div class="card-avatar" style="border-radius:8px">
            ${i?s`<img src=${i} alt=${t} onError=${y=>y.target.style.display="none"}/>`:c}
          </div>
        </div>
        <div class="card-name">
          ${t}
          ${a.verified&&s`<i class="fas fa-circle-check verified-tick"/>`}
        </div>
        <div class="card-meta"><i class="fas fa-location-dot"/> ${r}</div>
        <div class="card-meta"><i class="fas fa-users"/> ${m} players registered</div>
        <div class="card-meta"><i class="fas fa-layer-group"/> ${a.category||a.league||"—"}</div>
        ${l&&s`<div class="card-meta">
          ${f&&s`<img class="country-flag" src=${"https://flagcdn.com/16x12/"+f+".png"} alt=${l+" flag"} onError=${y=>y.target.style.display="none"}/>`}${l}
        </div>`}
      </div>
      <div class="card-footer-row">
        <span>View Club</span>
        <i class="fas fa-arrow-right"/>
      </div>
    </a>`}function x(){return s`<div class="card" style="pointer-events:none">
      <div class="card-body">
        <div class="skeleton" style="width:45px;height:45px;border-radius:50%;margin-bottom:0.75rem"/>
        <div class="skeleton" style="width:70%;height:18px;margin-bottom:0.5rem"/>
        <div class="skeleton" style="width:50%;height:14px;margin-bottom:0.4rem"/>
        <div class="skeleton" style="width:60%;height:14px;margin-bottom:0.4rem"/>
      </div>
    </div>`}const ee=["All","Goalkeeper","Defender","Midfielder","Attacker"];function ae(){const[a,t]=g([]);return C(()=>{let n=!1;const i=new AbortController;return fetch("/api/public/countries",{credentials:"include",signal:i.signal}).then(l=>l.ok?l.json():Promise.reject(new Error("countries request failed"))).then(l=>{if(n)return;const f=Array.isArray(l)?l:l.countries||l.data||[];t(f.map(r=>({code:r.code||r.v||r.value||r.id,name:r.name||r.l||r.label||r.code||r.v||r.value||r.id,regionLabel:r.region_label||"State / Region",subregionLabel:r.subregion_label||"LGA / Local Area"})).filter(r=>r.code&&r.name))}).catch(l=>{l.name!=="AbortError"&&t([])}),()=>{n=!0,i.abort()}},[]),a}function se(a){const[t,n]=g([]),[i,l]=g(!1),[f,r]=g("State / Region");return C(()=>{if(!a){n([]),r("State / Region");return}const m=new AbortController;return l(!0),fetch("/api/public/countries/"+encodeURIComponent(String(a).toUpperCase())+"/regions",{credentials:"include",signal:m.signal}).then(c=>c.ok?c.json():Promise.reject(new Error("regions request failed"))).then(c=>{const p=Array.isArray(c)?c:c.regions||[];n(p.map(d=>typeof d=="string"?d:(d==null?void 0:d.name)||(d==null?void 0:d.state)||(d==null?void 0:d.region)||"").filter(Boolean)),r(c.region_label||"State / Region")}).catch(c=>{c.name!=="AbortError"&&n([])}).finally(()=>{m.signal.aborted||l(!1)}),()=>m.abort()},[a]),[t,i,f]}function te(a,t){const[n,i]=g([]),[l,f]=g(!1),[r,m]=g("LGA / Local Area");return C(()=>{if(!a||!t){i([]),m("LGA / Local Area");return}const c=new AbortController;return f(!0),fetch("/api/public/countries/"+encodeURIComponent(String(a).toUpperCase())+"/regions/"+encodeURIComponent(t)+"/subregions",{credentials:"include",signal:c.signal}).then(p=>p.ok?p.json():Promise.reject(new Error("subregions request failed"))).then(p=>{const d=Array.isArray(p)?p:p.subregions||[];i(d.map(b=>typeof b=="string"?b:(b==null?void 0:b.name)||(b==null?void 0:b.lga)||(b==null?void 0:b.subregion)||"").filter(Boolean)),m(p.subregion_label||"LGA / Local Area")}).catch(p=>{p.name!=="AbortError"&&i([])}).finally(()=>{c.signal.aborted||f(!1)}),()=>c.abort()},[a,t]),[n,l,r]}function ie(){const[a,t]=g("players"),[n,i]=g([]),[l,f]=g(!0),[r,m]=g(1),[c,p]=g(1),[d,b]=g(""),[$,y]=g([]),[re,A]=g(!1),[q,B]=g(!1),[o,L]=g({position:"All",country:"",state:"All",lga:"All",gender:"All",verified:"All"}),oe=ae(),[le,ne,F]=se(o.country),[ce,de,N]=te(o.country,o.state==="All"?"":o.state),ue=S(),O=S(),P=S(0),U=async e=>{const u=await fetch(e,{headers:{Accept:"application/json"}});if(!u.ok)throw new Error("Request failed ("+u.status+")");return u.json()},z=(e,u)=>{if(Array.isArray(e))return e;for(const v of u)if(Array.isArray(e&&e[v]))return e[v];return[]};C(()=>{new URLSearchParams(window.location.search).get("type")==="clubs"&&t("clubs")},[]);const R=me(["players","clubs","player_stats","stat_submission_players"],6e3),D=S(R),G=M(async()=>{const e=++P.current,u=D.current!==R;D.current=R,u||f(!0);try{let v;if(a==="players"){const h=new URLSearchParams({page:r,limit:12});o.position&&o.position!=="All"&&h.set("position",o.position),o.country&&h.set("country",o.country),o.state&&o.state!=="All"&&h.set("state",o.state),o.lga&&o.lga!=="All"&&h.set("lga",o.lga),o.verified==="true"&&h.set("verified","true"),d&&h.set("q",d),v="/api/public/players?"+h}else{const h=new URLSearchParams({page:r,limit:12});o.country&&h.set("country",o.country),o.state&&o.state!=="All"&&h.set("state",o.state),o.lga&&o.lga!=="All"&&h.set("lga",o.lga),d&&h.set("q",d),v="/api/public/clubs?"+h}const w=await U(v);if(e!==P.current)return;i(z(w,["data","players","clubs"]));const _=Number(w.pages||w.total_pages||w.totalPages||1);p(Number.isFinite(_)&&_>0?_:1)}catch(v){console.error(v),e===P.current&&!u&&(i([]),p(1))}finally{e===P.current&&f(!1)}},[a,r,o,d,R]);C(()=>{m(1)},[a,o,d]),C(()=>{G()},[G]);const fe=e=>{const u=e.target.value;if(b(u),clearTimeout(O.current),u.length<2){y([]),A(!1);return}O.current=setTimeout(async()=>{try{const[v,w]=await Promise.all([U("/api/public/players?q="+encodeURIComponent(u)+"&limit=5"),U("/api/public/clubs?q="+encodeURIComponent(u)+"&limit=3")]),_=z(v,["data","players"]).map(E=>({...E,_type:"player"})),h=z(w,["data","clubs"]).map(E=>({...E,_type:"club"}));y([..._,...h]),A(!0)}catch{A(!1)}},300)},T=(e,u)=>L(v=>({...v,[e]:u})),ge=()=>s`<div>
      <div class="sidebar-head">Filters <button style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:0.8rem" onClick=${()=>L({position:"All",country:"",state:"All",lga:"All",gender:"All",verified:"All"})}>Reset</button></div>
      <div class="filter-group"><label class="filter-label">Country</label><select class="filter-select" value=${o.country} onChange=${e=>L(u=>({...u,country:e.target.value,state:"All",lga:"All"}))}><option value="">All Countries</option>${oe.map(e=>s`<option key=${e.code} value=${String(e.code).toUpperCase()}>${e.name}</option>`)}</select></div>
      <div class="filter-group"><label class="filter-label">${F}</label><select class="filter-select" value=${o.state} disabled=${!o.country||ne} onChange=${e=>L(u=>({...u,state:e.target.value,lga:"All"}))}><option value="All">All ${F}s</option>${le.map(e=>s`<option key=${e} value=${e}>${e}</option>`)}</select></div>
      <div class="filter-group"><label class="filter-label">${N}</label><select class="filter-select" value=${o.lga} disabled=${!o.state||o.state==="All"||de} onChange=${e=>T("lga",e.target.value)}><option value="All">All ${N}s</option>${ce.map(e=>s`<option key=${e} value=${e}>${e}</option>`)}</select></div>
      ${a==="players"&&s`<div class="filter-group">
        <label class="filter-label">Position</label>
        <select class="filter-select" value=${o.position} onChange=${e=>T("position",e.target.value)}>
          ${ee.map(e=>s`<option key=${e} value=${e}>${e}</option>`)}
        </select>
      </div>`}
      <div class="filter-group">
        <label class="filter-label">Verified Only</label>
        <select class="filter-select" value=${o.verified} onChange=${e=>T("verified",e.target.value)}>
          <option value="All">All</option>
          <option value="true">Verified ✓</option>
        </select>
      </div>
    </div>`;return s`<div>
      <${J}/>
      <div class="hero-strip">
        <h1><i class="fas fa-search"/> Browse Players & Clubs</h1>
        <p>Discover verified football talent across Nigeria and Africa</p>
      </div>

      <div class="search-bar">
        <div class="search-wrap">
          <div class="search-input-row">
            <i class="fas fa-search"/>
            <input
              ref=${ue}
              type="text"
              placeholder="Search players or clubs…"
              value=${d}
              onInput=${fe}
              onFocus=${()=>$.length>0&&A(!0)}
              onBlur=${()=>setTimeout(()=>A(!1),200)}
            />
            ${d&&s`<button style="background:none;border:none;color:var(--muted);cursor:pointer" onClick=${()=>{b(""),y([]),A(!1)}}>
              <i class="fas fa-times"/>
            </button>`}
          </div>
          <div class=${"typeahead"+(re?" active":"")}>
            ${$.filter(e=>e._type==="player").length>0&&s`<div class="typeahead-header">Players</div>`}
            ${$.filter(e=>e._type==="player").map(e=>s`<div key=${e.id||e._id} class="typeahead-item" onClick=${()=>window.location.href="/players/"+encodeURIComponent(e.id||e._id)}>
              <div class="ta-avatar">${(e.name||e.fullName||"?")[0]}</div>
              <div><div class="ta-name">${e.name||e.fullName||"Unknown Player"}</div><div class="ta-meta">${e.position||""} · ${e.club||e.currentClub||e.current_club||""}</div></div>
            </div>`)}
            ${$.filter(e=>e._type==="club").length>0&&s`<div class="typeahead-header">Clubs</div>`}
            ${$.filter(e=>e._type==="club").map(e=>s`<div key=${e.id||e._id} class="typeahead-item" onClick=${()=>window.location.href="/clubs/"+encodeURIComponent(e.id||e._id)}>
              <div class="ta-avatar" style="border-radius:4px">${(e.name||e.club_name||"?")[0]}</div>
              <div><div class="ta-name">${e.name||e.club_name||"Unknown Club"}</div><div class="ta-meta">${e.city||e.state||e.region||""}</div></div>
            </div>`)}
            ${$.length===0&&s`<div style="padding:1rem;color:var(--muted);font-size:0.9rem">No results found</div>`}
          </div>
        </div>
      </div>

      <div class="main-wrap">
        <!-- SIDEBAR desktop -->
        <div class=${"sidebar"+(q?" mobile-active":"")}>
          <${ge}/>
        </div>
        ${q&&s`<div class="sidebar-overlay active" onClick=${()=>B(!1)}/>`}

        <div>
          <button class="filter-toggle" onClick=${()=>B(!0)}>
            <i class="fas fa-sliders"/> Filters
          </button>
          <div class="tab-bar">
            <button class=${"tab-btn"+(a==="players"?" active":"")} onClick=${()=>t("players")}>
              <i class="fas fa-user"/> Players
            </button>
            <button class=${"tab-btn"+(a==="clubs"?" active":"")} onClick=${()=>t("clubs")}>
              <i class="fas fa-shield-halved"/> Clubs
            </button>
          </div>

          ${l?s`<div class="results-grid">${Array(9).fill(0).map((e,u)=>s`<${x} key=${u}/>`)}</div>`:n.length===0?s`<div class="empty-state"><i class="fas fa-search"/><h3>No results found</h3><p>Try adjusting your filters or search term.</p></div>`:s`<div class="results-grid">
              ${a==="players"?n.map(e=>s`<${X} key=${e.id} player=${e}/>`):n.map(e=>s`<${Z} key=${e.id} club=${e}/>`)}
            </div>`}

          ${!l&&c>1&&s`<div class="pagination">
            <button class="page-btn" disabled=${r===1} onClick=${()=>m(e=>e-1)}><i class="fas fa-chevron-left"/></button>
            ${Array.from({length:Math.min(c,7)},(e,u)=>{const v=u+1;return s`<button key=${v} class=${"page-btn"+(v===r?" active":"")} onClick=${()=>m(v)}>${v}</button>`})}
            <button class="page-btn" disabled=${r===c} onClick=${()=>m(e=>e+1)}><i class="fas fa-chevron-right"/></button>
          </div>`}

          <div class="paywall-hint">
            <i class="fas fa-lock"/> <strong>Full stats and contact details</strong> are visible to registered users.
            <a href="/register"> Create a free account</a> or <a href="/pricing"> upgrade your plan</a> to unlock everything.
          </div>
        </div>
      </div>
      <${Q}/>
    </div>`}H(s`<${ie}/>`,document.getElementById("app"))})();
