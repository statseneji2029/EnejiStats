import{d as ye,A as ua,b as Se,h as fa,p as ga,a as ma}from"./htm.module-ColuG08O.js";import{u as N,P as ba,a as ke,f as ze,b as Ie}from"./positions-Btg6v9kO.js";const Fe=O=>O.replace(/_/g," ").replace(/\b\w/g,P=>P.toUpperCase()),qe=(O,P)=>{var g;return(O==="competition"?[P.category,P.age_group,P.place,P.start_date?`${P.start_date}${P.end_date?` – ${P.end_date}`:""}`:"",P.status]:[P.description,((g=P.applies_to)==null?void 0:g.length)===1?`${Fe(P.applies_to[0])}s only`:""]).filter(Boolean).join(" · ")};async function Te(O,P,g,D){const q=new URLSearchParams;P&&q.set("q",P),O==="level"&&g&&q.set("applies_to",g),O==="competition"&&q.set("limit","20");const A=await fetch(`/api/catalogue/${O==="competition"?"competitions":"levels"}?${q}`,{headers:{Accept:"application/json"},credentials:"include",signal:D});if(!A.ok)throw new Error(`HTTP ${A.status}`);const K=await A.json(),t=O==="competition"?K==null?void 0:K.competitions:K==null?void 0:K.levels;return Array.isArray(t)?t:[]}function Re({kind:O,id:P,value:g,onPick:D,label:q,appliesTo:A,required:K,disabled:t,placeholder:be,hint:re,error:te}){const[ie,$e]=ye(""),[M,se]=ye(!1),[de,ve]=ye(null),[we,ae]=ye(!1),[J,le]=ye(null),he=ua(null),X=O==="competition"?"competition":"level";Se(()=>{if(!M||g)return;const S=new AbortController,Z=window.setTimeout(()=>{ae(!1),Te(O,ie.trim(),A,S.signal).then(ve).catch(()=>{S.signal.aborted||(ve([]),ae(!0))})},ie?250:0);return()=>{window.clearTimeout(Z),S.abort()}},[M,ie,O,A,g]),Se(()=>{if(!g||(J==null?void 0:J.name)===g)return;const S=new AbortController;return Te(O,g,A,S.signal).then(Z=>{var xe;return le((xe=Z.find(_e=>_e.name.toLowerCase()===g.toLowerCase()))!=null?xe:null)}).catch(()=>{}),()=>S.abort()},[g,O,A]),Se(()=>{if(!M)return;const S=Z=>{he.current&&!he.current.contains(Z.target)&&se(!1)};return document.addEventListener("mousedown",S),()=>document.removeEventListener("mousedown",S)},[M]);const ne=S=>{le(S),se(!1),$e(""),D(S.name,S)},ce=()=>{le(null),ve(null),D("",null),se(!0)},ee=q?N("label",{class:"ecp__label",for:P,children:[q,K?N("span",{class:"ecp__req","aria-hidden":"true",children:" *"}):null]}):null;if(g){const S=J&&J.name.toLowerCase()===g.toLowerCase()?J:null,Z=S?qe(O,S):"";return N("div",{class:"ecp",children:[ee,N("div",{class:"ecp__chosen",children:[N("span",{class:"ecp__icon","aria-hidden":"true",children:N("i",{class:`fas ${O==="competition"?"fa-trophy":"fa-layer-group"}`})}),N("span",{class:"ecp__text",children:[N("strong",{children:g}),Z?N("small",{children:Z}):null,S!=null&&S.canonical_id?N("small",{class:"ecp__id",children:S.canonical_id}):null]}),N("button",{type:"button",id:P,class:"ecp__change",onClick:ce,disabled:t,children:"Change"})]}),te?N("small",{class:"ecp__error",role:"alert",children:te}):re?N("small",{class:"ecp__hint",children:re}):null]})}return N("div",{class:"ecp",ref:he,onKeyDown:S=>{S.key==="Escape"&&se(!1)},children:[ee,N("input",{id:P,class:"ecp__input",type:"search",role:"combobox","aria-expanded":M,"aria-controls":`${P}-list`,"aria-autocomplete":"list","aria-invalid":te?!0:void 0,value:ie,autoComplete:"off",disabled:t,required:K,placeholder:be!=null?be:O==="competition"?"Search registered competitions":"Search levels",onFocus:()=>se(!0),onInput:S=>{$e(S.currentTarget.value),se(!0)}}),M?N("ul",{class:"ecp__list",id:`${P}-list`,role:"listbox","aria-label":`${Fe(X)} results`,children:de===null?N("li",{class:"ecp__note",children:"Searching…"}):we?N("li",{class:"ecp__note ecp__note--bad",children:["The ",X," list could not be loaded. Check your connection and try again."]}):de.length?de.map(S=>{const Z=qe(O,S);return N("li",{role:"presentation",children:N("button",{type:"button",role:"option","aria-selected":"false",class:"ecp__option",onClick:()=>ne(S),children:[N("span",{class:"ecp__icon","aria-hidden":"true",children:N("i",{class:`fas ${O==="competition"?"fa-trophy":"fa-layer-group"}`})}),N("span",{class:"ecp__text",children:[N("strong",{children:S.name}),Z?N("small",{children:Z}):null,S.canonical_id?N("small",{class:"ecp__id",children:S.canonical_id}):null]})]})},S.id)}):N("li",{class:"ecp__note",children:[ie.trim()?`No registered ${X} matches “${ie.trim()}”.`:`No ${X} has been registered yet.`," ",O==="competition"?"Competitions are registered by the Communications Officer or the admin.":"Levels are created by the admin."]})}):null,te?N("small",{class:"ecp__error",role:"alert",children:te}):re?N("small",{class:"ecp__hint",children:re}):null]})}(function(){const{h:O,render:P}=ga,{useState:g,useEffect:D,useRef:q,useCallback:A,useMemo:K}=ma,t=fa.bind(O),be=Object.fromEntries(ba),re=["Professional","Semi-Professional","Academy","Local","University"],te=["English","French","Arabic","Portuguese","Hausa","Yoruba","Igbo","Swahili","Amharic","Zulu","Afrikaans","Twi","Wolof","Fulani","Spanish","German","Italian"],ie=["B.Sc.","M.Sc.","Ph.D.","HND","OND","O-Level (WAEC/NECO)","A-Level","NCE","MBA","B.Eng.","B.Ed.","B.Tech.","Other"],$e=new Date().getFullYear(),M=a=>a&&a.replace(/\b\w/g,e=>e.toUpperCase());function se(a){return String(a==null?"":a).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function de(a,e){const r=new Date,s=i=>i.toLocaleDateString("en-GB",{day:"2-digit",month:"long",year:"numeric"}),d=ae.find(i=>i.id===e)||{},o=a.firstName||"",c=a.lastName||"",p=a.fullName||[o,a.middleName,c].filter(Boolean).join(" ")||"",f=a.clubName||a.agencyName||a.affiliatedClub||"";return{fullName:p||"Not provided",firstName:o||p.split(" ")[0]||"Not provided",lastName:c||p.split(" ").slice(-1)[0]||"",email:a.email||"Not provided",phone:a.phone||"Not provided",userId:"Will be assigned upon successful registration",userType:d.label||e||"",userRole:d.label||e||"",userCategory:a.playerLevel||a.clubLevel||a.agentType||a.affiliationType||"Standard",department:a.roleInOrg||a.specialization||"N/A",organization:a.affiliatedClub||a.agencyName||"N/A",businessName:f||"N/A",registrationDate:s(r),acceptedDate:s(r),currentDate:s(r),applicationName:"EnejiStats",companyName:"Enejistats"}}function ve(a,e){return a.replace(/\{\{(\w+)\}\}/g,(r,s)=>e.hasOwnProperty(s)?se(e[s]):"")}async function we(a){try{const e=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(a));return Array.from(new Uint8Array(e)).map(r=>r.toString(16).padStart(2,"0")).join("")}catch{return""}}const ae=[{id:"player",icon:"⚽",label:"Player",desc:"Track match stats, manage your profile, connect with agents."},{id:"club",icon:"🏟️",label:"Club",desc:"Manage your squad and request professional stats tracking."},{id:"scout",icon:"🔍",label:"Scout",desc:"Search, watchlist and compare players across Africa."},{id:"agent",icon:"🤝",label:"Agent",desc:"Represent players, manage contracts and generate reports."},{id:"dco",icon:"📋",label:"Data-Collection Officer",desc:"Earn by tracking match statistics in real time on the pitch."},{id:"supervisor",icon:"👁️",label:"Supervisor",desc:"Oversee Data-Collection Officers and validate match statistics."}];function J(a,e){D(()=>{function r(s){a.current&&!a.current.contains(s.target)&&e()}return document.addEventListener("mousedown",r),()=>document.removeEventListener("mousedown",r)},[a,e])}function le(a,e,r){const[s,d]=g(e);return D(()=>{let o=!1;return fetch(a).then(c=>c.ok?c.json():Promise.reject()).then(c=>{if(o)return;const p=r?r(c):c;p&&(Array.isArray(p)?p.length>0:Object.keys(p).length>0)&&d(p)}).catch(()=>{}),()=>{o=!0}},[a]),s}function he(){const a=le("/api/config/positions",be,d=>d.positions||d.data||d),e=le("/api/config/player-levels",re,d=>Array.isArray(d)?d:d.levels||d.data||re),r=le("/api/public/countries",[],d=>(Array.isArray(d)?d:d.countries||d.data||[]).map(c=>({code:c.code||c.v||c.value||c.id,name:c.name||c.l||c.label||c.code||c.v||c.value||c.id,regionLabel:c.region_label||"State / Region",subregionLabel:c.subregion_label||"LGA / Local Area"})).filter(c=>c.code&&c.name)),s=K(()=>Object.values(a).flat(),[a]);return{posMap:a,playerLevels:e,countries:r,allPositions:s}}function X(a){const[e,r]=g([]),[s,d]=g(!1),[o,c]=g("State / Region");return D(()=>{if(!a){r([]),c("State / Region");return}const p=new AbortController;return d(!0),fetch("/api/public/countries/"+encodeURIComponent(String(a).toUpperCase())+"/regions",{credentials:"include",signal:p.signal}).then(f=>f.ok?f.json():Promise.reject(new Error("regions request failed"))).then(f=>{const i=Array.isArray(f)?f:f.regions||[];r(i.map(l=>typeof l=="string"?l:(l==null?void 0:l.name)||(l==null?void 0:l.state)||(l==null?void 0:l.region)||"").filter(Boolean)),c(f.region_label||"State / Region")}).catch(f=>{f.name!=="AbortError"&&r([])}).finally(()=>{p.signal.aborted||d(!1)}),()=>p.abort()},[a]),[e,s,o]}function ne(a,e){const[r,s]=g([]),[d,o]=g(!1),[c,p]=g("LGA / Local Area");return D(()=>{if(!a||!e){s([]),p("LGA / Local Area");return}const f=new AbortController;o(!0);const i="/api/public/countries/"+encodeURIComponent(String(a).toUpperCase())+"/regions/"+encodeURIComponent(e)+"/subregions";return fetch(i,{credentials:"include",signal:f.signal}).then(l=>l.ok?l.json():Promise.reject(new Error("subregions request failed"))).then(l=>{const v=Array.isArray(l)?l:l.subregions||[];s(v.map(w=>typeof w=="string"?w:(w==null?void 0:w.name)||(w==null?void 0:w.lga)||(w==null?void 0:w.subregion)||"").filter(Boolean)),p(l.subregion_label||"LGA / Local Area")}).catch(l=>{l.name!=="AbortError"&&s([])}).finally(()=>{f.signal.aborted||o(!1)}),()=>f.abort()},[a,e]),[r,d,c]}let ce=null;function ee(a,e="info"){if(!ce)return;const r=Date.now();ce(s=>[...s,{id:r,msg:a,type:e}]),setTimeout(()=>ce(s=>s.filter(d=>d.id!==r)),4e3)}function S(){const[a,e]=g([]);return D(()=>(ce=e,()=>{ce=null}),[]),t`<div class="toast-container">${a.map(r=>t`<div key=${r.id} class=${"toast "+r.type}>${r.msg}</div>`)}</div>`}function Z({size:a}){return t`<a href="/" class="logo-link">
    <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
  </a>`}function xe(){const[a,e]=g(!1);return t`
    <header class="site-header" role="banner">
      <div class="inner">
        <${Z}/>
        <button class="hamburger" onClick=${()=>e(r=>!r)} aria-label="Toggle menu" aria-expanded=${a}>
          <i class=${a?"fas fa-times":"fas fa-bars"} aria-hidden="true"></i>
        </button>
        <ul class=${"site-nav"+(a?" open":"")} role="list">
          <li><a href="/">Home</a></li>
          <li><a href="/about">About</a></li>
          <li><a href="/livescore">Livescore</a></li>
          <li><a href="/leaderboard">Leaderboard</a></li>
          <li><a href="/pricing">Pricing</a></li>
          <li><a href="/contact">Contact</a></li>
          <li><a href="/register" class="btn-register active">Register</a></li>
          <li><a href="/login">Sign In</a></li>
        </ul>
      </div>
    </header>`}function _e(){return t`
    <footer class="site-footer" role="contentinfo">
      <div class="footer-grid">
        <div class="footer-col">
          <h4>About</h4>
          <p>EnejiStats is Africa's trusted football data platform — data-driven talent tracking across Nigeria and the continent.</p>
          <p style="margin-top:8px;font-style:italic;color:#f5b800;font-size:.8rem">Tracking talent with precision, integrity and reliability.</p>
        </div>
        <div class="footer-col">
          <h4>Quick Links</h4>
          <ul>${["Home","About","Pricing","Leaderboard","Contact","Register"].map(a=>t`<li key=${a}><a href=${a==="Home"?"/":`/${a.toLowerCase()}`}>${a}</a></li>`)}</ul>
        </div>
        <div class="footer-col">
          <h4>For Users</h4>
          <ul>
            <li><a href="#">Player Stats</a></li>
            <li><a href="#">Club Stats</a></li>
            <li><a href="/register?role=dco">Become a Data-Collection Officer</a></li>
            <li><a href="/register?role=scout">Become a Scout</a></li>
            <li><a href="/register?role=agent">Agent Programme</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Connect</h4>
          <p><a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a></p>
          <div class="footer-social">
            ${[["fab fa-twitter","#"],["fab fa-facebook","#"],["fab fa-instagram","#"],["fab fa-linkedin","#"],["fab fa-youtube","#"]].map(([a,e],r)=>t`<a key=${r} href=${e} target="_blank" rel="noopener noreferrer"><i class=${a}></i></a>`)}
          </div>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${$e} EnejiStats. All rights reserved.</span>
        <span><a href="/privacy-terms" style="margin-left:12px">Terms</a><a href="/privacy-terms#privacy" style="margin-left:12px">Privacy</a><a href="/cookies" style="margin-left:12px">Cookies</a></span>
      </div>
    </footer>`}function De({current:a}){const e=["Choose Role","Your Details","Challenge & Review"];return t`
    <div style="margin-bottom:28px">
      <div class="step-indicator" role="list" aria-label="Registration steps">
        ${e.map((r,s)=>t`
          <div key=${s} class="step-wrap" role="listitem">
            <div class=${"step-bubble"+(s<a?" done":s===a?" active":"")}
              aria-label=${r+(s<a?" — completed":s===a?" — current":"")}
              aria-current=${s===a?"step":void 0}>
              ${s<a?t`<i class="fas fa-check" style="font-size:.7rem" aria-hidden="true"></i>`:s+1}
            </div>
            <div class="step-label" style=${s===a?"color:#f5b800":""}>${r}</div>
          </div>
          ${s<e.length-1?t`<div class=${"step-line"+(s<a?" done":"")} aria-hidden="true"></div>`:""}
        `)}
      </div>
    </div>`}function pe({value:a,onChange:e,label:r,required:s}){const[d,o]=g(a?"captured":"idle"),c=()=>{if(o("loading"),!navigator.geolocation){o("error"),ee("Geolocation is not supported by your browser.","error");return}navigator.geolocation.getCurrentPosition(p=>{e({lat:p.coords.latitude,lng:p.coords.longitude,acc:p.coords.accuracy}),o("captured")},p=>{o("error"),ee("Could not get location — check permissions and retry.","error")},{enableHighAccuracy:!0,timeout:15e3})};return t`
    <div class="form-group" style="margin-bottom:0">
      <label>${r||"GPS Location"}${s?t`<span class="req"> *</span>`:""}</label>
      <button type="button" class=${"btn btn-sm "+(d==="captured"?"btn-success":"btn-primary")} onClick=${c}>
        <i class="fas fa-map-marker-alt" aria-hidden="true"></i>
        ${d==="loading"?"Getting location…":d==="captured"?"✓ Location captured — tap to update":"📍 Get My Location"}
      </button>
      ${d==="loading"?t`<p class="helper-text" style="margin-top:6px"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Acquiring GPS…</p>`:""}
      ${d==="error"?t`<p class="error-text"  style="margin-top:6px"><i class="fas fa-exclamation-triangle" aria-hidden="true"></i> Failed — check browser permissions and retry.</p>`:""}
      ${d==="captured"&&a?t`
        <div class="gps-coords" style="margin-top:8px" aria-live="polite">
          Lat: ${a.lat.toFixed(6)} | Lng: ${a.lng.toFixed(6)} | ±${a.acc.toFixed(0)}m
        </div>
        <div style="margin-top:10px;border-radius:8px;overflow:hidden;height:150px">
          <iframe src=${"https://maps.google.com/maps?q="+a.lat+","+a.lng+"&z=15&output=embed"}
            allowfullscreen loading="lazy" style="width:100%;height:100%;border:none"
            title="Your location on map"></iframe>
        </div>`:""}
    </div>`}function Be(a){if(!a)return{score:0,label:"",color:""};let e=0;a.length>=8&&e++,/[A-Z]/.test(a)&&e++,/[0-9]/.test(a)&&e++,/[^A-Za-z0-9]/.test(a)&&e++;const r=["Weak","Fair","Strong","Very Strong"],s=["#ef4444","#f97316","#f59e0b","#22c55e"];return{score:e,label:r[e-1]||"",color:s[e-1]||"#ef4444"}}function Me({pw:a}){const{score:e,label:r,color:s}=Be(a),d=[{label:"8+ chars",met:a.length>=8},{label:"Uppercase",met:/[A-Z]/.test(a)},{label:"Number",met:/[0-9]/.test(a)},{label:"Special",met:/[^A-Za-z0-9]/.test(a)}];return a?t`
    <div>
      <div class="pw-bar" role="progressbar" aria-valuenow=${e*25} aria-valuemin="0" aria-valuemax="100">
        <div class="pw-fill" style=${{width:e/4*100+"%",background:s}}></div>
      </div>
      <p class="pw-label" style=${{color:s}}>${r}</p>
      <div class="pw-rules" aria-label="Password requirements">
        ${d.map((o,c)=>t`<span key=${c} class=${"pw-rule"+(o.met?" met":"")}>
          <i class=${"fas fa-"+(o.met?"check":"times")} style="font-size:.65rem;margin-right:3px" aria-hidden="true"></i>${o.label}
        </span>`)}
      </div>
    </div>`:null}function je(a){return a<1024*1024?(a/1024).toFixed(1)+"KB":(a/(1024*1024)).toFixed(2)+"MB"}function oe({id:a,label:e,accept:r,maxMB:s,required:d,value:o,onChange:c,hint:p}){var w;const f=q(),i=(s||1)*1024*1024,l=h=>{const m=h.target.files[0];if(m){if(m.size>i){ee("File too large. Max "+(s||1)+"MB","error");return}c(m)}},v=o&&((w=o.type)!=null&&w.startsWith("image/"))?URL.createObjectURL(o):null;return t`
    <div class="form-group" style="margin-bottom:0">
      <label for=${"file-"+a}>${e}${d?t`<span class="req"> *</span>`:""}</label>
      <div class="file-upload-area" onClick=${()=>f.current.click()} role="button" tabIndex="0"
        onKeyDown=${h=>h.key==="Enter"&&f.current.click()}>
        <div class="icon"><i class="fas fa-cloud-upload-alt" aria-hidden="true"></i></div>
        <p>${o?"Click to change":"Click to upload"}</p>
        ${p?t`<p style="font-size:.72rem;color:#475569;margin-top:3px">${p}</p>`:""}
      </div>
      ${o?t`
        <div class="file-preview">
          ${v?t`<img src=${v} alt="Preview of uploaded file"/>`:""}
          <div class="file-info"><span>${o.name}</span><small>${je(o.size)}</small></div>
          <button type="button" class="btn btn-sm btn-danger" onClick=${h=>{h.stopPropagation(),c(null)}} aria-label="Remove file">
            <i class="fas fa-trash" aria-hidden="true"></i>
          </button>
        </div>`:""}
      <input ref=${f} id=${"file-"+a} type="file" accept=${r} style="display:none" onChange=${l}/>
    </div>`}function He({value:a,onChange:e}){const[r,s]=g("idle"),d=q(),o=A(c=>{if(clearTimeout(d.current),!c.includes("@")||!c.includes(".")){s("idle");return}s("checking"),d.current=setTimeout(async()=>{try{const f=await(await fetch("/api/auth/check-email?email="+encodeURIComponent(c))).json();s(f.available?"ok":"taken")}catch{s("idle")}},300)},[]);return t`
    <div class="form-group">
      <label for="email-field">Email Address <span class="req">*</span></label>
      <div class="input-group">
        <input id="email-field" type="email" class="form-control" value=${a}
          onInput=${c=>{e(c.target.value),o(c.target.value)}}
          placeholder="you@example.com" autocomplete="email"
          aria-describedby="email-status-msg" aria-invalid=${r==="taken"?"true":"false"}/>
        <span class="input-icon" aria-hidden="true">
          ${r==="checking"?t`<i class="fas fa-spinner fa-spin"></i>`:""}
          ${r==="ok"?t`<i class="fas fa-check"  style="color:#22c55e"></i>`:""}
          ${r==="taken"?t`<i class="fas fa-times"  style="color:#ef4444"></i>`:""}
        </span>
      </div>
      ${r==="ok"?t`<p id="email-status-msg" class="email-status ok"   role="status"><i class="fas fa-check-circle" aria-hidden="true"></i> Email available</p>`:""}
      ${r==="taken"?t`<p id="email-status-msg" class="email-status err"  role="alert"><i class="fas fa-times-circle" aria-hidden="true"></i> Already registered — <a href="/login">Sign in?</a></p>`:""}
    </div>`}function ue({label:a,value:e,onChange:r,countries:s,required:d,placeholder:o}){const[c,p]=g(""),[f,i]=g(!1),l=q(),v=A(()=>i(!1),[]);J(l,v);const w=s.find(y=>y.code===e),h=K(()=>s.filter(y=>y.name.toLowerCase().includes(c.toLowerCase())).slice(0,40),[s,c]),m=y=>{r(y.code),p(""),i(!1)};return t`
    <div class="form-group" ref=${l}>
      <label>${a||"Country"}${d?t`<span class="req"> *</span>`:""}</label>
      <div class="smart-select-wrap">
        <div class="input-group">
          <input class="form-control" value=${w?w.name:c}
            onInput=${y=>{p(y.target.value),r(""),i(!0)}}
            onFocus=${()=>i(!0)}
            placeholder=${o||"Search country…"}
            aria-autocomplete="list" aria-expanded=${f} role="combobox"/>
          <span class="input-icon" aria-hidden="true"><i class="fas fa-chevron-down" style="font-size:.7rem"></i></span>
        </div>
        ${f&&h.length?t`
          <div class="smart-select-results" role="listbox">
            ${h.map(y=>t`
              <div key=${y.code} class="smart-select-item" role="option"
                onMouseDown=${E=>{E.preventDefault(),m(y)}}>
                <span>${y.name}</span><small style="color:var(--muted);margin-left:8px">${y.code}</small>
              </div>`)}
          </div>`:""}
      </div>
    </div>`}function fe({states:a,loading:e,regionLabel:r,value:s,onChange:d,phOverride:o}){const[c,p]=g(s||""),[f,i]=g(!1),l=q(),v=A(()=>i(!1),[]);J(l,v),D(()=>{s!==void 0&&s!==c&&p(s||"")},[s]);const w=o||(r?"Select "+r.toLowerCase()+"…":"Select state / region…"),h=K(()=>(a||[]).filter(m=>m.toLowerCase().includes(c.toLowerCase())).slice(0,60),[a,c]);return e?t`<div class="loading-shimmer" style="margin-top:6px"></div>`:t`
    <div class="smart-select-wrap" ref=${l}>
      <div class="input-group">
        <input class="form-control" value=${c}
          onInput=${m=>{p(m.target.value),d(""),i(!0)}}
          onFocus=${()=>{i(!0),p("")}}
          placeholder=${w}
          aria-autocomplete="list" aria-expanded=${f} role="combobox"/>
        <span class="input-icon" aria-hidden="true"><i class="fas fa-chevron-down" style="font-size:.7rem"></i></span>
      </div>
      ${f&&h.length?t`
        <div class="smart-select-results" role="listbox">
          ${h.map(m=>t`
            <div key=${m} class="smart-select-item" role="option"
              onMouseDown=${y=>{y.preventDefault(),p(m),d(m),i(!1)}}>
              ${m}
            </div>`)}
        </div>`:""}
    </div>`}function ge({lgas:a,loading:e,subregionLabel:r,value:s,onChange:d,phOverride:o}){const[c,p]=g(s||""),[f,i]=g(!1),l=q(),v=A(()=>i(!1),[]);J(l,v),D(()=>{s!==void 0&&s!==c&&p(s||"")},[s]);const w=o||(r?"Search "+r.toLowerCase()+"…":"Search local area…"),h=K(()=>(a||[]).filter(m=>m.toLowerCase().includes(c.toLowerCase())).slice(0,50),[a,c]);return e?t`<div class="loading-shimmer" style="margin-top:6px"></div>`:t`
    <div class="smart-select-wrap" ref=${l}>
      <div class="input-group">
        <input class="form-control" value=${c} placeholder=${w}
          onInput=${m=>{p(m.target.value),d(""),i(!0)}}
          onFocus=${()=>i(!0)}
          aria-autocomplete="list" aria-expanded=${f} role="combobox"/>
        <span class="input-icon" aria-hidden="true"><i class="fas fa-chevron-down" style="font-size:.7rem"></i></span>
      </div>
      ${f&&h.length?t`
        <div class="smart-select-results" role="listbox">
          ${h.map(m=>t`
            <div key=${m} class="smart-select-item" role="option"
              onMouseDown=${y=>{y.preventDefault(),p(m),d(m),i(!1)}}>
              ${m}
            </div>`)}
        </div>`:""}
    </div>`}function Pe({d:a,set:e,countries:r,required:s,title:d,subtitle:o,gpsField:c,gpsLabel:p}){const[f,i,l]=X(a.country),[v,w,h]=ne(a.country,a.state);a[c||"gps"];const[y,E]=g(""),[b,L]=g(!1),x=q(),k=A(()=>L(!1),[]);J(x,k);const j=(r||[]).find(u=>u.code===a.country),$=K(()=>(r||[]).filter(u=>u.name.toLowerCase().includes(y.toLowerCase())).slice(0,50),[r,y]);return t`
    <div class="section-block">
      <div class="section-block-title"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> ${d||"Location"}</div>
      ${o?t`<p class="helper-text" style="margin-bottom:12px">${o}</p>`:""}
      <div class="form-row" style="margin-bottom:12px">
        <div class="form-group" style="margin-bottom:0">
          <label>Country${s?t`<span class="req"> *</span>`:""}</label>
          <div class="smart-select-wrap" ref=${x}>
            <div class="input-group">
              <input class="form-control"
                value=${j?j.name:y}
                onInput=${u=>{E(u.target.value),e("country",""),e("state",""),e("lga",""),L(!0)}}
                onFocus=${()=>{L(!0),E("")}}
                placeholder="Search country…"
                aria-autocomplete="list" aria-expanded=${b} role="combobox"/>
              <span class="input-icon" aria-hidden="true"><i class="fas fa-globe-africa" style="font-size:.75rem"></i></span>
            </div>
            ${b&&$.length?t`
              <div class="smart-select-results" role="listbox">
                ${$.map(u=>t`
                  <div key=${u.code} class="smart-select-item" role="option"
                    onMouseDown=${I=>{I.preventDefault(),e("country",u.code),e("state",""),e("lga",""),E(""),L(!1)}}>
                    <span>${u.name}</span><small style="color:var(--muted);margin-left:8px">${u.code}</small>
                  </div>`)}
              </div>`:""}
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label>${l}${s?t`<span class="req"> *</span>`:""}</label>
          <${fe} states=${f} loading=${i} regionLabel=${l}
            value=${a.state||""}
            onChange=${u=>{e("state",u),e("lga","")}}/>
        </div>
      </div>
      <div class="form-row" style="margin-bottom:16px">
        <div class="form-group" style="margin-bottom:0">
          <label>${h}${s?t`<span class="req"> *</span>`:""}</label>
          <${ge} lgas=${v} loading=${w} subregionLabel=${h}
            value=${a.lga||""}
            onChange=${u=>e("lga",u)}/>
        </div>
      </div>
    </div>`}function Ae({value:a,onChange:e,required:r}){const[s,d]=g(a||""),[o,c]=g(!1),p=q(),f=A(()=>c(!1),[]);J(p,f),D(()=>{a&&d(a)},[a]);const i=K(()=>ie.filter(l=>l.toLowerCase().includes(s.toLowerCase())),[s]);return t`
    <div class="form-group">
      <label>Educational Qualification${r?t`<span class="req"> *</span>`:""}</label>
      <div class="smart-select-wrap" ref=${p}>
        <div class="input-group">
          <input class="form-control" value=${s} placeholder="Search qualification…"
            onInput=${l=>{d(l.target.value),e(""),c(!0)}}
            onFocus=${()=>c(!0)}/>
          <span class="input-icon" aria-hidden="true"><i class="fas fa-graduation-cap" style="font-size:.8rem"></i></span>
        </div>
        ${o&&i.length?t`
          <div class="smart-select-results">
            ${i.map(l=>t`
              <div key=${l} class="smart-select-item"
                onMouseDown=${v=>{v.preventDefault(),d(l),e(l),c(!1)}}>
                ${l}
              </div>`)}
          </div>`:""}
      </div>
      ${a?t`<p class="success-text" style="margin-top:4px"><i class="fas fa-check-circle" aria-hidden="true"></i> ${a}</p>`:""}
    </div>`}function Ne({label:a,options:e,value:r,onChange:s,required:d,placeholder:o}){const[c,p]=g(""),[f,i]=g(!1),l=q(),v=A(()=>i(!1),[]);J(l,v);const w=e.filter(m=>m.toLowerCase().includes(c.toLowerCase())&&!r.includes(m)),h=m=>{s(r.includes(m)?r.filter(y=>y!==m):[...r,m]),p("")};return t`
    <div class="form-group" ref=${l}>
      <label>${a}${d?t`<span class="req"> *</span>`:""}</label>
      <div style="position:relative">
        <div class="tag-input" onClick=${()=>i(!0)}>
          ${r.map(m=>t`<span key=${m} class="tag-item">${m}
            <button type="button" onClick=${y=>{y.stopPropagation(),h(m)}} aria-label=${"Remove "+m}>×</button>
          </span>`)}
          <input type="text" value=${c}
            onInput=${m=>p(m.target.value)}
            onFocus=${()=>i(!0)}
            placeholder=${r.length?"":"+ "+(o||"Add…")}
            style="background:none;border:none;outline:none;color:#e2e8f0;font-size:.82rem;flex:1;min-width:80px"/>
        </div>
        ${f&&w.length?t`
          <div class="tag-dropdown">
            ${w.map(m=>t`
              <div key=${m} class="tag-dropdown-item"
                onMouseDown=${y=>{y.preventDefault(),h(m)}}>
                ${m}
              </div>`)}
          </div>`:""}
      </div>
    </div>`}function Ye({value:a,clubId:e,onSelect:r,level:s,country:d,state:o,lga:c,required:p}){const[f,i]=g(a||""),[l,v]=g([]),[w,h]=g(!1),[m,y]=g(!1),E=q(),b=q(),L=A(()=>h(!1),[]);J(b,L);const x=A(async $=>{if($.length<2){v([]);return}y(!0);try{const u=new URLSearchParams({q:$});s&&u.set("level",s),d&&u.set("country",d),o&&u.set("state",o),c&&u.set("lga",c);const F=await(await fetch("/api/public/clubs?"+u.toString())).json();let G=(F.clubs||F.data||F.results||[]).slice(0,30);const _=$.toLowerCase();if(c){const z=c.toLowerCase();G=G.filter(C=>(C.lga||C.local_area||"").toLowerCase().includes(z)||(C.name||C.club_name||"").toLowerCase().includes(_))}else if(o){const z=o.toLowerCase();G=G.filter(C=>(C.state||C.region||"").toLowerCase().includes(z)||(C.name||C.club_name||"").toLowerCase().includes(_))}else if(d){const z=d.toLowerCase();G=G.filter(C=>(C.country||C.country_code||"").toLowerCase().includes(z)||(C.name||C.club_name||"").toLowerCase().includes(_))}v(G.slice(0,20)),h(!0)}catch{v([])}finally{y(!1)}},[s,d,o,c]),k=$=>{const u=$.target.value;i(u),r(u,""),clearTimeout(E.current),E.current=setTimeout(()=>x(u),350)},j=$=>{const u=$.name||$.club_name||$.title||"";i(u),r(u,$.id||$._id||$.club_id||""),h(!1),v([])};return t`
    <div class="form-group" style="margin-bottom:0" ref=${b}>
      <label>Current Club${p?t`<span class="req"> *</span>`:""}</label>
      <p class="helper-text" style="margin-bottom:6px">Search registered clubs or type "Free Agent"${c||o||d?t` — filtered by your location`:""}</p>
      <div class="search-wrap" style="position:relative">
        <div class="input-group">
          <input class="form-control" value=${f} onInput=${k} placeholder="Club name or Free Agent…"
            aria-autocomplete="list" aria-expanded=${w} role="combobox"/>
          ${m?t`<span class="input-icon"><i class="fas fa-spinner fa-spin" style="font-size:.75rem" aria-hidden="true"></i></span>`:""}
          ${e?t`<span class="input-icon" style="color:#22c55e" aria-hidden="true"><i class="fas fa-check-circle"></i></span>`:""}
        </div>
        ${w&&l.length?t`
          <div class="search-results" style="padding:4px 0" role="listbox">
            ${l.map($=>{const u=$.name||$.club_name||"",I=u.split(" ").slice(0,2).map(Q=>Q[0]||"").join("").toUpperCase()||"?",F=$.logo_url||$.logo||$.badge||"",G=$.level||$.club_level||"",_=$.nickname||$.club_nickname||"",z=$.country_name||$.country||"",C=$.state||$.region||"",W=$.lga||$.local_area||$.city||"",T=$.home_ground||$.primary_ground||$.stadium||"",R=$.founded||$.year_founded||"",H=$.registration_status||$.status||"";return t`
                <div key=${$.id||u} class="club-result-card" role="option"
                  onMouseDown=${Q=>{Q.preventDefault(),j($)}}>
                  <div class="club-badge" style=${F?"background:transparent;padding:0;overflow:hidden":""}>
                    ${F?t`<img src=${F} alt=${u} style="width:100%;height:100%;object-fit:cover;border-radius:8px;"
                          onError=${Q=>{Q.target.style.display="none"}}/>`:I}
                  </div>
                  <div class="club-result-info">
                    <span class="club-result-name">
                      ${u}
                      ${$.verified||$.is_verified?t`<i class="fas fa-check-circle" style="color:#3b82f6;font-size:.7rem;vertical-align:middle;margin-left:3px" aria-label="Verified"></i>`:""}
                    </span>
                    ${_?t`<span style="font-size:.71rem;color:#94a3b8;font-style:italic;display:block;margin-top:1px;line-height:1.2">"${_}"</span>`:""}
                    ${G?t`<span class="club-result-level"><i class="fas fa-layer-group" style="font-size:.65rem;margin-right:3px"></i>${G}</span>`:""}
                    <div class="club-result-fields">
                      ${z?t`<span class="club-result-field"><i class="fas fa-globe-africa" style="font-size:.62rem;color:var(--primary)"></i><strong>${z}</strong></span>`:""}
                      ${C?t`<span class="club-result-field"><i class="fas fa-map" style="font-size:.62rem;color:#64748b"></i>${C}</span>`:""}
                      ${W?t`<span class="club-result-field"><i class="fas fa-map-pin" style="font-size:.62rem;color:#64748b"></i>${W}</span>`:""}
                      ${T?t`<span class="club-result-field"><i class="fas fa-futbol" style="font-size:.62rem;color:#64748b"></i>${T}</span>`:""}
                      ${R?t`<span class="club-result-field"><i class="fas fa-calendar-alt" style="font-size:.62rem;color:#64748b"></i>Est. ${R}</span>`:""}
                      ${H?t`<span class="club-result-field"><i class="fas fa-certificate" style="font-size:.62rem;color:#64748b"></i>${H}</span>`:""}
                    </div>
                  </div>
                </div>`})}
          </div>`:""}
      </div>
      ${e?t`<p class="success-text" style="margin-top:4px"><i class="fas fa-check-circle" aria-hidden="true"></i> Club matched</p>`:f&&f.toLowerCase()!=="free agent"?t`<p class="warning-text" style="margin-top:4px"><i class="fas fa-exclamation-circle" aria-hidden="true"></i> No match yet — keep typing or type "Free Agent"</p>`:""}
    </div>`}function Ve({d:a,set:e,role:r}){const[s,d]=g(!1),[o,c]=g(!1);return t`
    <div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-lock" aria-hidden="true"></i> Account Credentials</div>
        <${He} value=${a.email||""} onChange=${p=>e("email",p)}/>
        <div class="form-row">
          <div class="form-group">
            <label for="field-pw">Password <span class="req">*</span></label>
            <div class="input-group">
              <input id="field-pw" type=${s?"text":"password"} class="form-control"
                value=${a.password||""} onInput=${p=>e("password",p.target.value)}
                placeholder="Create password" autocomplete="new-password"/>
              <span class="input-icon clickable" onClick=${()=>d(p=>!p)} aria-label=${s?"Hide password":"Show password"} role="button" tabIndex="0">
                <i class=${"fas fa-eye"+(s?"-slash":"")} aria-hidden="true"></i>
              </span>
            </div>
            <${Me} pw=${a.password||""}/>
          </div>
          <div class="form-group">
            <label for="field-cp">Confirm Password <span class="req">*</span></label>
            <div class="input-group">
              <input id="field-cp" type=${o?"text":"password"} class="form-control"
                value=${a.confirmPassword||""} onInput=${p=>e("confirmPassword",p.target.value)}
                placeholder="Repeat password" autocomplete="new-password"
                aria-invalid=${a.password&&a.confirmPassword&&a.password!==a.confirmPassword?"true":"false"}/>
              <span class="input-icon clickable" onClick=${()=>c(p=>!p)} aria-label=${o?"Hide confirm password":"Show confirm password"} role="button" tabIndex="0">
                <i class=${"fas fa-eye"+(o?"-slash":"")} aria-hidden="true"></i>
              </span>
            </div>
            ${a.password&&a.confirmPassword?t`
              <p class=${a.password===a.confirmPassword?"success-text":"error-text"} role="status">
                ${a.password===a.confirmPassword?"✓ Passwords match":"✗ Passwords do not match"}
              </p>`:""}
          </div>
        </div>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-phone" aria-hidden="true"></i> Contact</div>
        ${r!=="player"&&r!=="agent"?t`
          <div class="form-group">
            <label>${r==="club"?"Contact Person Name":"Full Name"} <span class="req">*</span></label>
            <input class="form-control" value=${a.fullName||""}
              autocapitalize="words"
              onInput=${p=>e("fullName",M(p.target.value))}
              placeholder="Enter full name"/>
          </div>`:""}
        <div class="form-row">
          <div class="form-group" style="margin-bottom:0">
            <label for="field-phone">Phone Number <span class="req">*</span></label>
            <input id="field-phone" type="tel" class="form-control" value=${a.phone||""}
              onInput=${p=>e("phone",p.target.value)} placeholder="+234 800 000 0000" autocomplete="tel"/>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label for="field-wa">WhatsApp</label>
            <input id="field-wa" type="tel" class="form-control"
              value=${a.samePhone?a.phone:a.whatsapp||""}
              onInput=${p=>e("whatsapp",p.target.value)}
              placeholder="+234 800 000 0000"
              disabled=${!!a.samePhone}/>
            <div class="same-phone-row">
              <input type="checkbox" id="sameph" checked=${!!a.samePhone} onChange=${p=>e("samePhone",p.target.checked)}/>
              <label for="sameph">Same as phone</label>
            </div>
          </div>
        </div>
      </div>
    </div>`}function Ue({d:a,set:e,posMap:r,playerLevels:s,countries:d,allPositions:o}){const[c,p,f]=X(a.country),[i,l,v]=ne(a.country,a.state),w=Object.entries(r||{}).filter(([,b])=>Array.isArray(b)&&b.length),h=ke(a.preferredPosition),m=(a.secondaryPositions||[]).filter(b=>b!==a.preferredPosition),y=b=>{e("preferredPosition",b),e("positionCategory",ke(b)),e("secondaryPositions",(a.secondaryPositions||[]).filter(L=>L!==b))},E=b=>e("secondaryPositions",m.includes(b)?m.filter(L=>L!==b):[...m,b]);return t`
    <div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-user" aria-hidden="true"></i> Personal Details</div>
        <div class="form-row">
          <div class="form-group">
            <label for="fn">First Name <span class="req">*</span></label>
            <input id="fn" class="form-control" value=${a.firstName||""} autocapitalize="words" onInput=${b=>e("firstName",M(b.target.value))} placeholder="First name" autocomplete="given-name"/>
          </div>
          <div class="form-group">
            <label for="mn">Middle Name</label>
            <input id="mn" class="form-control" value=${a.middleName||""} autocapitalize="words" onInput=${b=>e("middleName",M(b.target.value))} placeholder="Optional"/>
          </div>
        </div>
        <div class="form-group">
          <label for="ln">Last Name <span class="req">*</span></label>
          <input id="ln" class="form-control" value=${a.lastName||""} autocapitalize="words" onInput=${b=>e("lastName",M(b.target.value))} placeholder="Last name / Surname" autocomplete="family-name"/>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="dob">Date of Birth <span class="req">*</span></label>
            <input id="dob" type="date" class="form-control" value=${a.dob||""} onChange=${b=>e("dob",b.target.value)} autocomplete="bday"/>
          </div>
          <div class="form-group">
            <label for="gender">Gender <span class="req">*</span></label>
            <select id="gender" class="form-control" value=${a.gender||""} onChange=${b=>e("gender",b.target.value)}>
              <option value="">Select</option><option>Male</option><option>Female</option>
            </select>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:16px">
          <input type="checkbox" id="dobvis" checked=${!!a.dobVisible} onChange=${b=>e("dobVisible",b.target.checked)} style="accent-color:var(--primary)"/>
          <label for="dobvis" style="font-size:.82rem;color:#cbd5e1;cursor:pointer">Show my age / DOB publicly on my profile</label>
        </div>
        <!-- Country — populated from GET /api/public/countries -->
        <div class="form-row">
          <${ue} label="Country / Nationality" value=${a.country||""}
            onChange=${b=>{e("country",b),e("nationality",b),e("state",""),e("lga","")}}
            countries=${d} required=${!0}/>
          <div class="form-group">
            <!-- regionLabel from GET /api/public/countries/{code}/regions -->
            <label>${f} <span class="req">*</span></label>
            <${fe} states=${c} loading=${p} regionLabel=${f}
              value=${a.state||""}
              onChange=${b=>{e("state",b),e("lga","")}}/>
          </div>
        </div>
        <div class="form-group">
          <!-- subregionLabel from GET /api/public/countries/{code}/regions/{r}/subregions -->
          <label>${v} <span class="req">*</span></label>
          <${ge} lgas=${i} loading=${l} subregionLabel=${v}
            value=${a.lga||""}
            onChange=${b=>e("lga",b)}/>
        </div>
        <div class="form-group">
          <label>Street / Detailed Address <span class="req">*</span></label>
          <textarea class="form-control" rows="2" value=${a.detailedAddress||""}
            onInput=${b=>e("detailedAddress",b.target.value)}
            placeholder="House number, street, area, town…"></textarea>
        </div>
        <${oe} id="photo" label="Profile Photo" accept="image/*" maxMB=${.5}
          value=${a.profilePhoto||null} onChange=${b=>e("profilePhoto",b)} hint="Max 500 KB"/>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-futbol" aria-hidden="true"></i> Football Profile</div>
        <div class="form-group">
          <label>Player Level <span class="req">*</span></label>
          <${Re} kind="level" appliesTo="player" id="reg-player-level" required=${!0}
            value=${a.playerLevel||""} placeholder="Search and select your level"
            onPick=${b=>e("playerLevel",b)} />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Height (cm) <span class="req">*</span></label>
            <input type="number" class="form-control" value=${a.height||""}
              onInput=${b=>e("height",b.target.value)} placeholder="e.g. 178" min="140" max="220"/>
          </div>
          <div class="form-group">
            <label>Weight (kg) <span class="req">*</span></label>
            <input type="number" class="form-control" value=${a.weight||""}
              onInput=${b=>e("weight",b.target.value)} placeholder="e.g. 72" min="30" max="180"/>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Dominant Foot <span class="req">*</span></label>
            <select class="form-control" value=${a.dominantFoot||""} onChange=${b=>e("dominantFoot",b.target.value)}>
              <option value="">Select</option><option>Right</option><option>Left</option><option>Both</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="reg-primary-position">Primary Position <span class="req">*</span></label>
            <select id="reg-primary-position" class="form-control" value=${a.preferredPosition||""} onChange=${b=>y(b.target.value)}>
              <option value="">Select one position</option>
              ${w.map(([b,L])=>t`<optgroup key=${b} label=${b+"s"}>
                ${L.map(x=>t`<option key=${x} value=${x}>${x} — ${Ie(x)}</option>`)}
              </optgroup>`)}
            </select>
            <div class="field-hint">One position only — where you play most.</div>
          </div>
          <div class="form-group">
            <label>Position Category</label>
            <output class=${"position-derived"+(h?" is-set":"")}>${h||"Set automatically from your primary position"}</output>
          </div>
        </div>
        <fieldset class="position-secondary" disabled=${!a.preferredPosition}>
          <legend>Secondary Positions <span class="position-optional">(optional — select every other position you can play)</span></legend>
          ${w.map(([b,L])=>t`
            <div key=${b} class="position-secondary-group">
              <span class="position-secondary-label">${b}s</span>
              <div class="checkbox-group" role="group" aria-label=${b+" secondary positions"}>
                ${L.filter(x=>x!==a.preferredPosition).map(x=>t`
                  <label key=${x} class=${"check-chip"+(m.includes(x)?" active":"")} title=${Ie(x)}>
                    <input type="checkbox" checked=${m.includes(x)} onChange=${()=>E(x)}/>${x}
                  </label>`)}
              </div>
            </div>`)}
        </fieldset>
        ${a.preferredPosition?t`<p class="position-preview" role="status"><i class="fas fa-shirt" aria-hidden="true"></i> Shown on your player card as <strong>${ze(a.preferredPosition,m)}</strong></p>`:""}
        <!-- ClubSearch receives country/state/lga for location-sensitive filtering -->
        <${Ye}
          value=${a.currentClub||""} clubId=${a.clubId||""} level=${a.playerLevel||""}
          country=${a.country||""} state=${a.state||""} lga=${a.lga||""}
          required=${!0}
          onSelect=${(b,L)=>{e("currentClub",b),e("clubId",L)}}/>
      </div>
    </div>`}function Oe({value:a,venueData:e,onSelect:r,country:s,countryName:d,state:o,lga:c,label:p,required:f,placeholder:i}){const[l,v]=g(a||""),[w,h]=g([]),[m,y]=g(!1),[E,b]=g(!1),L=q(),x=q();D(()=>{v(a||"")},[a]),D(()=>{const u=I=>{x.current&&!x.current.contains(I.target)&&y(!1)};return document.addEventListener("mousedown",u),()=>document.removeEventListener("mousedown",u)},[]);const k=A(async u=>{const I=String(u||"").trim();if(I.length<3){h([]),y(!1);return}b(!0);try{const F=d||s,G=new URLSearchParams({search:I,limit:"100"});F&&G.set("country",F),o&&G.set("state",o),c&&G.set("lga",c);const _=await fetch("/api/public/venues?"+G.toString(),{credentials:"include"});if(!_.ok){h([]);return}const z=await _.json();let C=Array.isArray(z)?z:z.venues||[];const W=I.toLowerCase();if(C=C.filter(T=>String(T.venue_name||T.name||T.stadium||T.stadium_name||T.ground_name||"").toLowerCase().includes(W)),c){const T=c.toLowerCase(),R=C.filter(H=>(H.lga||H.local_area||"").toLowerCase().includes(T));R.length>0&&(C=R)}else if(o){const T=o.toLowerCase(),R=C.filter(H=>(H.state||H.region||"").toLowerCase().includes(T));R.length>0&&(C=R)}else if(s){const T=F.toLowerCase(),R=C.filter(H=>(H.country||H.country_code||"").toLowerCase().includes(T));R.length>0&&(C=R)}h(C.slice(0,15)),y(!0)}catch{h([])}finally{b(!1)}},[s,d,o,c]),j=u=>{const I=u.target.value;v(I),I||r(null),clearTimeout(L.current),L.current=setTimeout(()=>k(I),350)},$=u=>{v(u.venue_name||u.name||u.stadium||u.stadium_name||u.ground_name||""),r(u),y(!1),h([])};return t`
    <div ref=${x} style="position:relative">
      <div class="form-group">
        <label>
          ${p||"Ground / Venue"}
          ${f?t`<span class="req"> *</span>`:t`<span style="font-weight:400;font-size:.72rem"> (optional)</span>`}
        </label>
        <p class="helper-text" style="margin-bottom:6px">
          <i class="fas fa-info-circle" aria-hidden="true"></i>
          Type 3+ characters to search DCO-registered venues${c||o||s?t` — filtered by your location`:""}
        </p>
        <div style="position:relative">
          <input class="form-control" value=${l}
            onInput=${j}
            onFocus=${()=>{l.length>=3&&y(!0)}}
            placeholder=${i||"Search registered venues…"}/>
          ${E?t`<span style="position:absolute;right:10px;top:50%;transform:translateY(-50%);color:var(--primary)"><i class="fas fa-spinner fa-spin" style="font-size:.75rem"></i></span>`:""}
          ${e&&!E?t`<span style="position:absolute;right:10px;top:50%;transform:translateY(-50%);color:var(--success)"><i class="fas fa-check-circle"></i></span>`:""}
        </div>
        ${m&&w.length?t`
          <div class="smart-select-results" role="listbox">
            ${w.map(u=>{const I=u.venue_name||u.name||u.stadium||u.stadium_name||u.ground_name||"—",F=u.venue_type||"",G=u.surface_type||"",_=u.capacity?Number(u.capacity).toLocaleString()+" seats":"",z=u.country||u.country_name||"",C=u.state||u.region||"",W=u.lga||u.local_area||u.subregion||"",T=u.city||u.town||"",R=u.province||u.county||"",H=u.full_address||u.address||"",Q=u.owner||u.managing_club||"";return t`
                <div key=${u._id||u.venue_id||u.id||I} class="smart-select-item" role="option"
                  onMouseDown=${me=>{me.preventDefault(),$(u)}}
                  style="padding:10px 14px">
                  <div style="font-weight:700;color:#e2e8f0;font-size:.9rem;margin-bottom:4px">${I}</div>
                  <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:4px">
                    ${F?t`<span style="font-size:.67rem;background:rgba(99,102,241,.18);color:#818cf8;border-radius:4px;padding:1px 6px">${F}</span>`:""}
                    ${G?t`<span style="font-size:.67rem;background:rgba(16,185,129,.14);color:#34d399;border-radius:4px;padding:1px 6px">${G}</span>`:""}
                    ${_?t`<span style="font-size:.67rem;background:rgba(245,184,0,.12);color:#fbbf24;border-radius:4px;padding:1px 6px"><i class="fas fa-users" style="font-size:.6rem;margin-right:2px"></i>${_}</span>`:""}
                  </div>
                  <div style="font-size:.72rem;color:#94a3b8;display:flex;flex-wrap:wrap;gap:6px;align-items:center">
                    ${z?t`<span><i class="fas fa-globe-africa" style="color:var(--primary);margin-right:2px;font-size:.62rem"></i>${z}</span>`:""}
                    ${C?t`<span style="color:#64748b">›</span><span>${C}</span>`:""}
                    ${W?t`<span style="color:#64748b">›</span><span>${W}</span>`:""}
                    ${T?t`<span style="color:#64748b">›</span><span>${T}</span>`:""}
                    ${R?t`<span style="color:#64748b">›</span><span>${R}</span>`:""}
                    ${Q?t`<span style="color:#64748b;margin-left:4px"><i class="fas fa-shield-alt" style="font-size:.6rem;margin-right:2px"></i>${Q}</span>`:""}
                  </div>
                  ${H?t`<div style="font-size:.68rem;color:#475569;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%"><i class="fas fa-road" style="font-size:.6rem;margin-right:3px"></i>${H}</div>`:""}
                </div>`})}
          </div>`:""}
        ${m&&!E&&w.length===0&&l.length>=3?t`
          <div class="smart-select-results">
            <div class="smart-select-item" style="color:#94a3b8;cursor:default;font-size:.82rem">
              <i class="fas fa-info-circle" style="margin-right:6px"></i>
              No venues found — ensure venues are registered by a DCO first
            </div>
          </div>`:""}
      </div>

      ${e?t`
        <div class="ground-detail-card">
          <div class="ground-name">
            <i class="fas fa-map-marker-alt"></i>
            ${e.venue_name||e.name}
            ${e.verified||e.is_verified?t`<i class="fas fa-check-circle" style="color:#3b82f6;font-size:.8rem" aria-label="Verified venue"></i>`:""}
          </div>
          <div class="ground-detail-grid">
            <div class="ground-detail-item">
              <strong>Venue Type</strong>
              <span>${e.venue_type||"—"}</span>
            </div>
            <div class="ground-detail-item">
              <strong>Surface</strong>
              <span>${e.surface_type||"—"}</span>
            </div>
            <div class="ground-detail-item">
              <strong>Capacity</strong>
              <span>${e.capacity?Number(e.capacity).toLocaleString()+" seats":"—"}</span>
            </div>
            <div class="ground-detail-item">
              <strong>Country</strong>
              <span>${e.country||e.country_name||"—"}</span>
            </div>
            <div class="ground-detail-item">
              <strong>State / Region</strong>
              <span>${e.state||e.region||"—"}</span>
            </div>
            <div class="ground-detail-item">
              <strong>LGA / Local Area</strong>
              <span>${e.lga||e.local_area||"—"}</span>
            </div>
            ${e.owner||e.managing_club?t`
            <div class="ground-detail-item">
              <strong>Owner / Club</strong>
              <span>${e.owner||e.managing_club}</span>
            </div>`:""}
            ${e.lighting?t`
            <div class="ground-detail-item">
              <strong>Floodlights</strong>
              <span>${e.lighting}</span>
            </div>`:""}
          </div>
          ${e.full_address||e.address?t`
            <div style="color:#94a3b8;margin-top:6px;font-size:.78rem;padding-top:6px;border-top:1px solid rgba(255,255,255,.06)">
              <i class="fas fa-road" style="color:var(--primary);margin-right:4px"></i>
              <strong style="color:#64748b;font-size:.7rem;text-transform:uppercase;letter-spacing:.6px">Address: </strong>
              ${e.full_address||e.address}
            </div>`:""}
          <button type="button" class="ground-clear-btn"
            onClick=${()=>{v(""),r(null)}}>
            <i class="fas fa-times"></i> Clear selection
          </button>
        </div>`:""}
    </div>`}function We({d:a,set:e,countries:r}){const[s,d,o]=X(a.country),[c,p,f]=ne(a.country,a.state),i=(r||[]).find(l=>l.code===a.country);return t`
    <div>
      <!-- 1. Club Level -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-layer-group" aria-hidden="true"></i> Club Level <span class="req">*</span></div>
        <div class="form-group" style="margin-bottom:0">
          <${Re} kind="level" appliesTo="club" id="reg-club-level" required=${!0}
            value=${a.clubLevel||""} placeholder="Search and select the club's level"
            onPick=${l=>e("clubLevel",l)} />
        </div>
      </div>

      <!-- 2. Club Location -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> Club Location</div>
        <div class="form-row">
          <${ue} label="Country" value=${a.country||""}
            onChange=${l=>{e("country",l),e("state",""),e("lga","")}}
            countries=${r} required=${!0}/>
          <div class="form-group">
            <label>${o} <span class="req">*</span></label>
            <${fe} states=${s} loading=${d} regionLabel=${o}
              value=${a.state||""}
              onChange=${l=>{e("state",l),e("lga","")}}/>
          </div>
        </div>
        <div class="form-group">
          <label>${f}</label>
          <${ge} lgas=${c} loading=${p} subregionLabel=${f}
            value=${a.lga||""}
            onChange=${l=>e("lga",l)}/>
        </div>
        <div class="form-group">
          <label>City / District <span class="req">*</span></label>
          <input class="form-control" required value=${a.city||""} autocapitalize="words" onInput=${l=>e("city",M(l.target.value))} placeholder="City, town or district name"/>
        </div>
        <${pe} label="Club Office / Location GPS" required=${!0} value=${a.clubOfficeGps||null} onChange=${l=>e("clubOfficeGps",l)}/>
      </div>

      <!-- 3. Club Details -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-building" aria-hidden="true"></i> Club Details</div>
        <div class="form-group">
          <label>Club Name <span class="req">*</span></label>
          <input class="form-control" required value=${a.clubName||""} autocapitalize="words" onInput=${l=>e("clubName",M(l.target.value))} placeholder="Official club name"/>
        </div>
        <div class="form-group">
          <label>Club Nickname <span style="font-weight:400;font-size:.72rem">(optional)</span></label>
          <input class="form-control" value=${a.clubNickname||""} autocapitalize="words" onInput=${l=>e("clubNickname",M(l.target.value))} placeholder="e.g. The Lions, Eagles…"/>
        </div>
        <div class="form-group">
          <label>Year Founded <span style="font-weight:400;font-size:.72rem">(optional)</span></label>
          <input type="number" class="form-control" value=${a.founded||""} onInput=${l=>e("founded",l.target.value)} placeholder="e.g. 1998" min="1800" max="2099"/>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Club Email <span style="font-weight:400;font-size:.72rem">(optional)</span></label>
            <input type="email" class="form-control" value=${a.clubEmail||""} onInput=${l=>e("clubEmail",l.target.value)} placeholder="club@example.com"/>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label>Club Phone <span style="font-weight:400;font-size:.72rem">(optional)</span></label>
            <input type="tel" class="form-control" value=${a.clubPhone||""} onInput=${l=>e("clubPhone",l.target.value)} placeholder="+234…"/>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label>Website <span style="font-weight:400;font-size:.72rem">(optional)</span></label>
          <input type="url" class="form-control" value=${a.website||""} onInput=${l=>e("website",l.target.value)} placeholder="https://…"/>
        </div>
      </div>

      <!-- 4. Registration Status -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-certificate" aria-hidden="true"></i> Club Registration Status</div>
        <div class="radio-group">
          ${[{v:"registered",l:"Officially Registered (CAC)",d:"Has Corporate Affairs Commission number"},{v:"unregistered",l:"Not Yet Registered",d:"Operating without formal registration"},{v:"pending",l:"Registration Pending",d:"Applied but not yet confirmed"}].map(l=>t`
            <div key=${l.v} class=${"radio-card"+(a.isRegistered===l.v?" active":"")} onClick=${()=>e("isRegistered",l.v)}>
              <h5>${l.l}</h5><p>${l.d}</p>
            </div>`)}
        </div>
        ${a.isRegistered==="registered"?t`
          <div class="form-group" style="margin-top:0.75rem;margin-bottom:0">
            <label>CAC Registration Number <span class="req">*</span></label>
            <input class="form-control" value=${a.cacNumber||""} onInput=${l=>e("cacNumber",l.target.value)} placeholder="RC000000"/>
          </div>`:""}
      </div>

      <!-- 5. Primary Ground — filtered by club location -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-futbol" aria-hidden="true"></i> Primary Ground <span class="req">*</span></div>
        <p class="helper-text" style="margin-bottom:.75rem">
          Select the club's home ground from DCO-registered venues.
          If the ground is not listed, ask your DCO to register it first in the Venues module.
        </p>
        <${Oe}
          value=${a.primaryGround&&(a.primaryGround.venue_name||a.primaryGround.name)||""}
          venueData=${a.primaryGround||null}
          onSelect=${l=>{e("primaryGround",l),l&&(l.country_code&&e("country",l.country_code),e("stadiumAddress",l.full_address||l.address||a.stadiumAddress||""),(l.state||l.region)&&e("state",l.state||l.region),l.lga&&e("lga",l.lga),l.city&&e("city",l.city),l.province&&e("province",l.province),l.county&&e("county",l.county))}}
          country=${a.country||""}
           countryName=${i?i.name:""}
          state=${a.state||""}
          lga=${a.lga||""}
          label="Primary Ground / Home Venue"
          required=${!0}
          placeholder="Type venue name to search…"/>
        ${a.primaryGround&&(a.primaryGround.full_address||a.primaryGround.address)?t`
          <p class="helper-text" style="margin-top:8px;color:var(--success)">
            <i class="fas fa-map-marker-alt" style="margin-right:4px"></i>
            <strong>Address on record:</strong> ${a.primaryGround.full_address||a.primaryGround.address}
          </p>`:""}
      </div>

      <!-- 6. Secondary Ground — filtered by club location -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-map-pin" aria-hidden="true"></i> Secondary / Alternate Ground <span style="font-weight:400;font-size:.75rem">(optional)</span></div>
        <p class="helper-text" style="margin-bottom:.75rem">
          Does this club play at a second ground? Select it below (also from registered venues).
        </p>
        <${Oe}
          value=${a.secondaryGround&&(a.secondaryGround.venue_name||a.secondaryGround.name)||""}
          venueData=${a.secondaryGround||null}
          onSelect=${l=>e("secondaryGround",l)}
          country=${a.country||""}
           countryName=${i?i.name:""}
          state=${a.state||""}
          lga=${a.lga||""}
          label="Secondary / Alternate Ground"
          required=${!1}
          placeholder="Type venue name to search…"/>
      </div>

      <!-- 7. Club Logo -->
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-image" aria-hidden="true"></i> Club Logo <span class="req">*</span></div>
        <${oe} id="logo" label="Club Logo / Crest" accept="image/*" maxMB=${1}
          value=${a.logo||null} onChange=${l=>e("logo",l)} hint="Required — Max 1 MB · PNG or JPEG recommended"/>
        ${a.logo?"":t`<p class="helper-text" style="margin-top:5px;color:var(--danger)"><i class="fas fa-exclamation-circle"></i> Club logo is required.</p>`}
      </div>
    </div>`}function Ke({d:a,set:e,countries:r}){const[s,d,o]=X(a.country),[c,p,f]=ne(a.country,a.state);return t`
    <div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-id-badge" aria-hidden="true"></i> Scout Profile</div>
        <div class="form-group">
          <label>Affiliation Type <span class="req">*</span></label>
          <div class="radio-group">
            ${[{v:"independent",l:"Independent Scout",desc:"Operate independently across regions."},{v:"club",l:"Club-Affiliated Scout",desc:"Officially scouting for a specific club."}].map(i=>t`
              <div key=${i.v} class=${"radio-card"+(a.affiliationType===i.v?" active":"")} onClick=${()=>e("affiliationType",i.v)}>
                <h5>${i.l}</h5><p>${i.desc}</p>
              </div>`)}
          </div>
        </div>
        ${a.affiliationType==="club"?t`
          <div class="form-group">
            <label>Affiliated Club <span class="req">*</span></label>
            <input class="form-control" value=${a.affiliatedClub||""} autocapitalize="words" onInput=${i=>e("affiliatedClub",M(i.target.value))} placeholder="Club name"/>
          </div>
          <div class="form-group">
            <label>Your Role in the Club</label>
            <input class="form-control" value=${a.roleInOrg||""} onInput=${i=>e("roleInOrg",i.target.value)} placeholder="e.g. Head of Recruitment"/>
          </div>`:""}
        ${a.affiliationType==="independent"?t`
          <div class="form-group">
            <label>Primary Operating Region <span class="req">*</span></label>
            <input class="form-control" value=${a.operatingRegion||""} autocapitalize="words" onInput=${i=>e("operatingRegion",M(i.target.value))} placeholder="e.g. West Africa, Lagos, etc."/>
          </div>`:""}
        <div class="form-row">
          <div class="form-group">
            <label>Years of Experience <span class="req">*</span></label>
            <input type="number" class="form-control" value=${a.yearsExperience||""}
              onInput=${i=>e("yearsExperience",i.target.value)} placeholder="e.g. 5" min="0" max="60"/>
          </div>
          <div class="form-group">
            <label>Specialization</label>
            <select class="form-control" value=${a.specialization||""} onChange=${i=>e("specialization",i.target.value)}>
              <option value="">Select area</option>
              ${["Youth/Academy","Senior Football","Goalkeepers","Defenders","Midfielders","Attackers","All-round"].map(i=>t`<option key=${i}>${i}</option>`)}
            </select>
          </div>
        </div>
        <div class="form-row" style="margin-top:4px">
          <${ue} label="Country" value=${a.country||""}
            onChange=${i=>{e("country",i),e("state",""),e("lga","")}}
            countries=${r} required=${!0}/>
          <div class="form-group">
            <label>${o} <span class="req">*</span></label>
            <${fe} states=${s} loading=${d} regionLabel=${o}
              value=${a.state||""}
              onChange=${i=>{e("state",i),e("lga","")}}/>
          </div>
        </div>
        <div class="form-group">
          <label>${f} <span class="req">*</span></label>
          <${ge} lgas=${c} loading=${p} subregionLabel=${f}
            value=${a.lga||""}
            onChange=${i=>e("lga",i)}/>
        </div>
        <${pe} label="Your Current Location GPS" required=${!0} value=${a.gps||null} onChange=${i=>e("gps",i)}/>
        <div class="form-group">
          <label>Street / Detailed Address <span class="req">*</span></label>
          <textarea class="form-control" rows="2" value=${a.detailedAddress||""}
            onInput=${i=>e("detailedAddress",i.target.value)}
            placeholder="House number, street, area, town…"></textarea>
        </div>
        <${oe} id="scout-photo" label="Profile Photo" accept="image/*" maxMB=${.5}
          value=${a.profilePhoto||null} onChange=${i=>e("profilePhoto",i)} hint="Optional · Max 500 KB"/>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-share-alt" aria-hidden="true"></i> Professional Links</div>
        <div class="form-row">
          <div class="form-group">
            <label>LinkedIn</label>
            <input class="form-control" value=${a.linkedin||""} onInput=${i=>e("linkedin",i.target.value)} placeholder="linkedin.com/in/…"/>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label>Instagram</label>
            <input class="form-control" value=${a.instagram||""} onInput=${i=>e("instagram",i.target.value)} placeholder="@handle"/>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label>Bio <span style="font-weight:400;font-size:.75rem">(max 500 chars)</span></label>
          <textarea class="form-control" rows="3" value=${a.bio||""}
            onInput=${i=>e("bio",i.target.value.slice(0,500))}
            placeholder="Describe your scouting experience…"></textarea>
          <p class="helper-text" style="text-align:right">${(a.bio||"").length}/500</p>
        </div>
      </div>
    </div>`}function Je({d:a,set:e,countries:r}){const[s,d,o]=X(a.country),[c,p,f]=ne(a.country,a.state);return t`
    <div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-id-badge" aria-hidden="true"></i> Account Type</div>
        <div class="radio-group">
          ${[{v:"individual",l:"Individual Agent",desc:"Representing players as an individual."},{v:"organisation",l:"Organisation / Agency",desc:"A company or agency representing multiple players."}].map(i=>t`
            <div key=${i.v} class=${"radio-card"+(a.agentType===i.v?" active":"")} onClick=${()=>e("agentType",i.v)}>
              <h5>${i.l}</h5><p>${i.desc}</p>
            </div>`)}
        </div>
      </div>
      ${a.agentType==="individual"?t`
        <div class="section-block">
          <div class="section-block-title"><i class="fas fa-user" aria-hidden="true"></i> Personal Details</div>
          <div class="form-row">
            <div class="form-group">
              <label>First Name <span class="req">*</span></label>
              <input class="form-control" value=${a.firstName||""} autocapitalize="words" onInput=${i=>e("firstName",M(i.target.value))} placeholder="First name"/>
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label>Last Name <span class="req">*</span></label>
              <input class="form-control" value=${a.lastName||""} autocapitalize="words" onInput=${i=>e("lastName",M(i.target.value))} placeholder="Last name"/>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Date of Birth <span class="req">*</span></label>
              <input type="date" class="form-control" value=${a.dob||""} onChange=${i=>e("dob",i.target.value)}/>
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label>Gender <span class="req">*</span></label>
              <select class="form-control" value=${a.gender||""} onChange=${i=>e("gender",i.target.value)}>
                <option value="">Select</option><option>Male</option><option>Female</option><option>Other</option>
              </select>
            </div>
          </div>
          <div class="form-group">
            <label>FIFA Licence / Accreditation</label>
            <input class="form-control" value=${a.fifaLicense||""} onInput=${i=>e("fifaLicense",i.target.value)} placeholder="e.g. FIFA Licensed Agent — optional"/>
          </div>
          <div class="form-row">
            <${ue} label="Country / Nationality" value=${a.country||""}
              onChange=${i=>{e("country",i),e("nationality",i),e("state",""),e("lga","")}}
              countries=${r} required=${!0}/>
            <div class="form-group">
              <label>${o} <span class="req">*</span></label>
              <${fe} states=${s} loading=${d} regionLabel=${o}
                value=${a.state||""}
                onChange=${i=>{e("state",i),e("lga","")}}/>
            </div>
          </div>
          <div class="form-group">
            <label>${f} <span class="req">*</span></label>
            <${ge} lgas=${c} loading=${p} subregionLabel=${f}
              value=${a.lga||""}
              onChange=${i=>e("lga",i)}/>
          </div>
          <${pe} label="Your Current Location GPS" required=${!0} value=${a.gps||null} onChange=${i=>e("gps",i)}/>
          <div class="form-group">
            <label>Street / Detailed Address <span class="req">*</span></label>
            <textarea class="form-control" rows="2" value=${a.detailedAddress||""}
              onInput=${i=>e("detailedAddress",i.target.value)}
              placeholder="House number, street, area, town…"></textarea>
          </div>
          <${oe} id="photo" label="Profile Photo" accept="image/*" maxMB=${.5}
            value=${a.profilePhoto||null} onChange=${i=>e("profilePhoto",i)} hint="Max 500 KB"/>
        </div>`:""}
      ${a.agentType==="organisation"?t`
        <div class="section-block">
          <div class="section-block-title"><i class="fas fa-building" aria-hidden="true"></i> Organisation Details</div>
          <div class="form-group">
            <label>Agency / Organisation Name <span class="req">*</span></label>
            <input class="form-control" value=${a.agencyName||""} autocapitalize="words" onInput=${i=>e("agencyName",M(i.target.value))} placeholder="Agency name"/>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Registration Number</label>
              <input class="form-control" value=${a.registrationNumber||""} onInput=${i=>e("registrationNumber",i.target.value)} placeholder="CAC or equivalent"/>
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label>Country of Registration</label>
              <!-- Separate country picker — does NOT affect the state/LGA cascade -->
              <${ue} label="" value=${a.countryOfRegistration||""} onChange=${i=>e("countryOfRegistration",i)} countries=${r}/>
            </div>
          </div>
          <div class="form-row" style="margin-top:4px">
            <${ue} label="Country" value=${a.country||""}
              onChange=${i=>{e("country",i),e("state",""),e("lga","")}}
              countries=${r} required=${!0}/>
            <div class="form-group">
              <label>${o} <span class="req">*</span></label>
              <${fe} states=${s} loading=${d} regionLabel=${o}
                value=${a.state||""}
                onChange=${i=>{e("state",i),e("lga","")}}/>
            </div>
          </div>
          <div class="form-group">
            <label>${f} <span class="req">*</span></label>
            <${ge} lgas=${c} loading=${p} subregionLabel=${f}
              value=${a.lga||""}
              onChange=${i=>e("lga",i)}/>
          </div>
          <${pe} label="Your Current Location GPS" required=${!0} value=${a.gps||null} onChange=${i=>e("gps",i)}/>
          <div class="form-group">
            <label>Street / Detailed Address <span class="req">*</span></label>
            <textarea class="form-control" rows="2" value=${a.detailedAddress||""}
              onInput=${i=>e("detailedAddress",i.target.value)}
              placeholder="House number, street, area, town…"></textarea>
          </div>
          <${oe} id="photo" label="Profile Photo" accept="image/*" maxMB=${.5}
            value=${a.profilePhoto||null} onChange=${i=>e("profilePhoto",i)} hint="Max 500 KB"/>
        </div>`:""}
      ${a.agentType?t`
        <div class="section-block">
          <div class="section-block-title"><i class="fas fa-briefcase" aria-hidden="true"></i> Professional Profile</div>
          <div class="form-row">
            <div class="form-group">
              <label>Years of Experience <span class="req">*</span></label>
              <input type="number" class="form-control" value=${a.yearsExperience||""}
                onInput=${i=>e("yearsExperience",i.target.value)} placeholder="e.g. 5" min="0" max="60"/>
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label>Website</label>
              <input type="url" class="form-control" value=${a.website||""} onInput=${i=>e("website",i.target.value)} placeholder="https://…"/>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Instagram</label>
              <input class="form-control" value=${a.instagram||""} onInput=${i=>e("instagram",i.target.value)} placeholder="@handle"/>
            </div>
            <div class="form-group" style="margin-bottom:0">
              <label>LinkedIn</label>
              <input class="form-control" value=${a.linkedin||""} onInput=${i=>e("linkedin",i.target.value)} placeholder="linkedin.com/in/…"/>
            </div>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label>Bio <span style="font-weight:400;font-size:.75rem">(max 500 chars)</span></label>
            <textarea class="form-control" rows="3" value=${a.bio||""}
              onInput=${i=>e("bio",i.target.value.slice(0,500))}
              placeholder="Describe your experience and services…"></textarea>
            <p class="helper-text" style="text-align:right">${(a.bio||"").length}/500</p>
          </div>
        </div>`:""}
    </div>`}function Ze({d:a,set:e,countries:r}){return t`
    <div>
      <div style="margin-bottom:16px">
        <span class="applicant-badge"><i class="fas fa-file-alt" aria-hidden="true"></i> Applicant — Not a registrant</span>
        <p class="helper-text">Your application will be reviewed by our admin team before activation.</p>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-user" aria-hidden="true"></i> Personal Information</div>
        <div class="form-row">
          <div class="form-group">
            <label>Date of Birth <span class="req">*</span></label>
            <input type="date" class="form-control" value=${a.dob||""} onChange=${s=>e("dob",s.target.value)}/>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label>Gender <span class="req">*</span></label>
            <select class="form-control" value=${a.gender||""} onChange=${s=>e("gender",s.target.value)}>
              <option value="">Select</option><option>Male</option><option>Female</option><option>Other</option>
            </select>
          </div>
        </div>
        <${Ae} value=${a.educationLevel||""} onChange=${s=>e("educationLevel",s)} required=${!0}/>
        <${Ne} label="Languages Spoken" options=${te} value=${a.languages||[]}
          onChange=${s=>e("languages",s)} placeholder="Add language" required=${!0}/>
      </div>
      <${Pe} d=${a} set=${e} countries=${r} required
        title="Residence & Location"
        subtitle="Enter your country, state, and local area of residence."/>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> GPS Location <span class="req">*</span></div>
        <${pe} value=${a.gps||null} onChange=${s=>e("gps",s)} label="Your Current GPS Location" required=${!0}/>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-home" aria-hidden="true"></i> Detailed Address</div>
        <div class="form-group" style="margin-bottom:0">
          <label>Street / Detailed Address <span class="req">*</span></label>
          <textarea class="form-control" rows="2" value=${a.detailedAddress||""}
            onInput=${s=>e("detailedAddress",s.target.value)}
            placeholder="House number, street, area, town…"></textarea>
        </div>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-camera" aria-hidden="true"></i> Profile Photo</div>
        <${oe} id="photo" label="Profile Photo" accept="image/*" maxMB=${.5}
          value=${a.profilePhoto||null} onChange=${s=>e("profilePhoto",s)} hint="Max 500 KB"/>
        <div class="note-card" style="margin-top:12px;margin-bottom:0">
          <i class="fas fa-info-circle" aria-hidden="true"></i> Your tier and match assignments are set by our admin team after verification. Earnings range from ₦400 to ₦1,400 per match depending on your tier. Bank details can be provided after account activation from your dashboard.
        </div>
      </div>
    </div>`}function Qe({d:a,set:e,countries:r}){const[s,d,o]=X(a.country||"");return t`
    <div>
      <div style="margin-bottom:16px">
        <span class="applicant-badge"><i class="fas fa-file-alt" aria-hidden="true"></i> Applicant — Not a registrant</span>
        <p class="helper-text">Your application will be reviewed by our admin team before activation.</p>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-user" aria-hidden="true"></i> Personal Information</div>
        <div class="form-row">
          <div class="form-group">
            <label>Date of Birth <span class="req">*</span></label>
            <input type="date" class="form-control" value=${a.dob||""} onChange=${c=>e("dob",c.target.value)}/>
          </div>
          <div class="form-group" style="margin-bottom:0">
            <label>Gender <span class="req">*</span></label>
            <select class="form-control" value=${a.gender||""} onChange=${c=>e("gender",c.target.value)}>
              <option value="">Select</option><option>Male</option><option>Female</option><option>Other</option>
            </select>
          </div>
        </div>
        <${Ae} value=${a.educationLevel||""} onChange=${c=>e("educationLevel",c)} required=${!0}/>
        <${Ne} label="Languages Spoken" options=${te} value=${a.languages||[]}
          onChange=${c=>e("languages",c)} placeholder="Add language" required=${!0}/>
      </div>
      <${Pe} d=${a} set=${e} countries=${r} required
        title="Location" subtitle="Select your country, then choose your state / region of residence."/>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> GPS Location <span class="req">*</span></div>
        <${pe} value=${a.gps||null} onChange=${c=>e("gps",c)} label="Your Current GPS Location" required=${!0}/>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-home" aria-hidden="true"></i> Detailed Address</div>
        <div class="form-group" style="margin-bottom:0">
          <label>Street / Detailed Address <span class="req">*</span></label>
          <textarea class="form-control" rows="2" value=${a.detailedAddress||""}
            onInput=${c=>e("detailedAddress",c.target.value)}
            placeholder="House number, street, area, town…"></textarea>
        </div>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-map-marker-alt" aria-hidden="true"></i> Area of Operation</div>
        <div class="form-group">
          <label>${o?o+"s":"States / Regions"} of Operation <span class="req">*</span></label>
          ${d?t`<div class="loading-shimmer" style="margin-top:6px"></div>`:s.length>0?t`<div class="checkbox-group" style="margin-top:8px" role="group" aria-label="States of operation">
              ${s.map(c=>t`
                <label key=${c} class=${"check-chip"+((a.statesOfOp||[]).includes(c)?" active":"")}>
                  <input type="checkbox"
                    checked=${(a.statesOfOp||[]).includes(c)}
                    onChange=${()=>{const p=a.statesOfOp||[];e("statesOfOp",p.includes(c)?p.filter(f=>f!==c):[...p,c])}}/>${c}
                </label>`)}
            </div>`:t`<p class="helper-text">Select a country above to load available regions.</p>`}
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Years of Experience <span class="req">*</span></label>
            <input type="number" class="form-control" value=${a.yearsExperience||""}
              onInput=${c=>e("yearsExperience",c.target.value)} placeholder="e.g. 3" min="0" max="60"/>
          </div>
        </div>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-file-pdf" aria-hidden="true"></i> CV / Resumé Upload</div>
        <${oe} id="cv" label="CV / Resumé" accept=".pdf,.doc,.docx" maxMB=${.5}
          value=${a.cv||null} onChange=${c=>e("cv",c)} required=${!0} hint="Required · PDF or Word · Max 500 KB"/>
      </div>
      <div class="section-block">
        <div class="section-block-title"><i class="fas fa-camera" aria-hidden="true"></i> Profile Photo</div>
        <${oe} id="photo" label="Profile Photo" accept="image/*" maxMB=${.5}
          value=${a.profilePhoto||null} onChange=${c=>e("profilePhoto",c)} hint="Max 500 KB"/>
        <div class="note-card" style="margin-top:12px;margin-bottom:0">
          <i class="fas fa-info-circle" aria-hidden="true"></i> Supervisors can oversee up to 11 Data-Collection Officers. Commission earnings range from ₦250 to ₦1,500 per supervised match depending on tier. Bank details can be provided after account activation from your dashboard.
        </div>
      </div>
    </div>`}function Xe({open:a,title:e,fetchUrl:r,apiUrl:s,contentHtml:d,onClose:o,onAccept:c,formData:p,role:f}){const i=q(),[l,v]=g(!1),[w,h]=g(d||""),[m,y]=g("terms"),[E,b]=g(0),[L,x]=g(!1),[k,j]=g(!1),[$,u]=g(null),I=A(()=>{r&&(x(!0),j(!1),fetch(r).then(_=>{if(!_.ok)throw new Error;return _.text()}).then(_=>{const z=new DOMParser().parseFromString(_,"text/html"),C=z.getElementById("terms-doc-content"),W=z.getElementById("privacy-doc-content"),T=p?de(p,f):null,R=Ce=>T?ve(Ce,T):Ce,H=R(C?C.innerHTML:""),Q=R(W?W.innerHTML:""),me=C?C.textContent:"",Le=W?W.textContent:"";h(C||W?"__TABBED__"+JSON.stringify({terms:H,privacy:Q}):R(z.body.innerHTML)),u({termsHtml:H,privHtml:Q,termsText:me,privText:Le})}).catch(()=>j(!0)).finally(()=>x(!1)))},[r,p,f]);if(D(()=>{if(a){if(v(!1),b(0),j(!1),i.current&&(i.current.scrollTop=0),r){I();return}s&&fetch(s).then(_=>_.ok?_.json():Promise.reject()).then(_=>{(_.content||_.html)&&h(_.content||_.html)}).catch(()=>{})}},[a]),D(()=>{if(!a)return;const _=i.current;if(!_)return;const z=()=>{const C=_.scrollHeight-_.clientHeight;if(C<=0){v(!0),b(100);return}const W=Math.round(_.scrollTop/C*100);b(W),_.scrollTop+_.clientHeight>=_.scrollHeight-12&&v(!0)};return _.addEventListener("scroll",z,{passive:!0}),z(),()=>_.removeEventListener("scroll",z)},[a,m]),!a)return null;const F=typeof w=="string"&&w.startsWith("__TABBED__");let G=null;if(F)try{G=JSON.parse(w.slice(10))}catch{}return t`
    <div class="overlay-backdrop" onClick=${o} role="dialog" aria-modal="true" aria-label=${e}>
      <div class="overlay-card" onClick=${_=>_.stopPropagation()}>
        <div class="overlay-header">
          <h3>${e}</h3>
          <button class="btn btn-sm btn-outline" onClick=${o}>Close</button>
        </div>
        <div style="height:3px;background:rgba(255,255,255,.08)" role="progressbar" aria-valuenow=${E} aria-valuemin="0" aria-valuemax="100">
          <div style=${{width:E+"%",height:"100%",background:"var(--gold)",transition:"width .15s"}}></div>
        </div>
        <div class="overlay-content" ref=${i}>
          ${L?t`
            <div style="text-align:center;padding:44px 0">
              <i class="fas fa-spinner fa-spin" style="font-size:1.8rem;color:var(--gold);display:block;margin-bottom:12px" aria-hidden="true"></i>
              <p style="color:#94a3b8;font-size:.85rem">Loading document…</p>
            </div>`:k?t`
            <div style="text-align:center;padding:28px 16px">
              <i class="fas fa-exclamation-triangle" style="color:#f59e0b;font-size:1.5rem;display:block;margin-bottom:10px" aria-hidden="true"></i>
              <p style="color:#94a3b8;font-size:.85rem;margin-bottom:14px">Could not load document. Check your connection and try again.</p>
              <button class="btn btn-outline btn-sm" onClick=${I}><i class="fas fa-redo" aria-hidden="true"></i> Retry</button>
            </div>`:G?t`
            <div class="overlay-tabs" role="tablist">
              <button class=${"overlay-tab-btn"+(m==="terms"?" active":"")} role="tab"
                aria-selected=${m==="terms"}
                onClick=${()=>{y("terms"),v(!1),i.current&&(i.current.scrollTop=0)}}>
                <i class="fas fa-file-contract" style="margin-right:5px" aria-hidden="true"></i>Terms of Service
              </button>
              <button class=${"overlay-tab-btn"+(m==="privacy"?" active":"")} role="tab"
                aria-selected=${m==="privacy"}
                onClick=${()=>{y("privacy"),v(!1),i.current&&(i.current.scrollTop=0)}}>
                <i class="fas fa-shield-alt" style="margin-right:5px" aria-hidden="true"></i>Privacy Policy
              </button>
            </div>
            <div class="overlay-doc" dangerouslySetInnerHTML=${{__html:m==="terms"?G.terms:G.privacy}}></div>`:t`<div dangerouslySetInnerHTML=${{__html:w}}></div>`}
        </div>
        <div class="overlay-footer">
          ${l?t`
            <div style="display:flex;gap:10px">
              <button class="btn btn-outline btn-full" onClick=${o}><i class="fas fa-times" aria-hidden="true"></i> Decline</button>
              <button class="btn btn-gold btn-full" onClick=${()=>{c($),o()}}><i class="fas fa-check" aria-hidden="true"></i> I Accept</button>
            </div>`:t`
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;padding:10px 14px;background:rgba(255,215,0,.06);border:1px solid rgba(255,215,0,.2);border-radius:8px">
              <i class="fas fa-arrow-down" style="color:var(--gold);animation:bounce .9s infinite alternate" aria-hidden="true"></i>
              <p style="font-size:.82rem;color:#fbbf24;margin:0">Scroll to the end of the document to unlock the Accept button.</p>
            </div>
            <div style="display:flex;gap:10px">
              <button class="btn btn-outline btn-full" onClick=${o}><i class="fas fa-times" aria-hidden="true"></i> Decline & Close</button>
              <button class="btn btn-gold btn-full" disabled style="opacity:.35;cursor:not-allowed">
                <i class="fas fa-lock" aria-hidden="true"></i> Accept (scroll to unlock)
              </button>
            </div>`}
        </div>
      </div>
    </div>`}function ea({role:a,d:e,onEdit:r,countries:s}){const d=p=>{var f;return((f=(s||[]).find(i=>i.code===p))==null?void 0:f.name)||p||"—"},o=p=>p||"—",c={player:[{title:"Personal",rows:[["Name",[e.firstName,e.middleName,e.lastName].filter(Boolean).join(" ")||"—"],["DOB",o(e.dob)],["Gender",o(e.gender)],["Country / Nationality",d(e.country)],["Height",e.height?e.height+"cm":"—"],["Dominant Foot",o(e.dominantFoot)],["DOB Visible",e.dobVisible?"Yes":"No"]]},{title:"Football",rows:[["Level",o(e.playerLevel)],["Position",e.preferredPosition?ze(e.preferredPosition,e.secondaryPositions||[]):"—"],["Position Category",ke(e.preferredPosition)||"—"],["Club",e.currentClub||(e.clubId?"Matched":"—")]]},{title:"Location",rows:[["Country",d(e.country)],["State / Region",o(e.state)],["Local Area",o(e.lga)],["Address",o(e.detailedAddress)]]},{title:"Account",rows:[["Email",o(e.email)],["Phone",o(e.phone)],["Photo",e.profilePhoto?"Uploaded":"Not uploaded"]]}],club:[{title:"Club",rows:[["Club Name",o(e.clubName)],["Level",o(e.clubLevel)],["Country",d(e.country)],["State / Region",o(e.state)],["Local Area",o(e.lga)],["City",o(e.city)],["Founded",o(e.founded)],["Office GPS",e.clubOfficeGps?e.clubOfficeGps.lat.toFixed(4)+", "+e.clubOfficeGps.lng.toFixed(4):"Not captured"]]},{title:"Grounds",rows:[["Primary Ground",e.primaryGround&&(e.primaryGround.venue_name||e.primaryGround.name)||"—"],["Secondary Ground",e.secondaryGround?e.secondaryGround.venue_name||e.secondaryGround.name||"—":"None"]]},{title:"Account",rows:[["Email",o(e.email)],["Phone",o(e.phone)],["Logo",e.logo?"Uploaded":"Not uploaded"]]}],scout:[{title:"Profile",rows:[["Affiliation",o(e.affiliationType)],[e.affiliationType==="independent"?"Region":"Club",e.affiliationType==="independent"?o(e.operatingRegion):o(e.affiliatedClub)],["Experience",e.yearsExperience?e.yearsExperience+" years":"—"],["Specialization",o(e.specialization)]]},{title:"Location",rows:[["Country",d(e.country)],["State / Region",o(e.state)],["Local Area",o(e.lga)],["GPS",e.gps?e.gps.lat.toFixed(4)+", "+e.gps.lng.toFixed(4):"Not captured"]]},{title:"Account",rows:[["Email",o(e.email)],["Phone",o(e.phone)]]}],agent:[{title:"Agent",rows:[["Type",e.agentType==="organisation"?"Organisation":"Individual"],["Name",e.agentType==="organisation"?o(e.agencyName):o([e.firstName,e.lastName].filter(Boolean).join(" ")||e.fullName)],["FIFA License",e.fifaLicense||"None"],["Experience",e.yearsExperience?e.yearsExperience+" yrs":"—"]]},{title:"Location",rows:[["Country",d(e.country)],["State / Region",o(e.state)],["Local Area",o(e.lga)],["GPS",e.gps?e.gps.lat.toFixed(4)+", "+e.gps.lng.toFixed(4):"Not captured"]]},{title:"Account",rows:[["Email",o(e.email)],["Phone",o(e.phone)]]}],dco:[{title:"DCO Application",rows:[["Full Name",o(e.fullName)],["Country",d(e.country)],["State / Region",o(e.state)],["Local Area",o(e.lga)],["Education",o(e.educationLevel)],["Languages",(e.languages||[]).join(", ")||"—"]]},{title:"Location",rows:[["GPS",e.gps?e.gps.lat.toFixed(4)+", "+e.gps.lng.toFixed(4):"Not captured"]]},{title:"Account",rows:[["Email",o(e.email)],["Phone",o(e.phone)]]}],supervisor:[{title:"Supervisor Application",rows:[["Full Name",o(e.fullName)],["Country",d(e.country)],["Regions of Op.",(e.statesOfOp||[]).slice(0,4).join(", ")||"—"],["Experience",e.yearsExperience?e.yearsExperience+" years":"—"],["Education",o(e.educationLevel)],["Languages",(e.languages||[]).join(", ")||"—"],["CV",e.cv?"Uploaded":"Not uploaded"]]},{title:"Location",rows:[["GPS",e.gps?e.gps.lat.toFixed(4)+", "+e.gps.lng.toFixed(4):"Not captured"]]},{title:"Account",rows:[["Email",o(e.email)],["Phone",o(e.phone)]]}]};return t`
    <div>
      ${(c[a]||[]).map((p,f)=>t`
        <div key=${f} class="review-section">
          <h4>${p.title}</h4>
          <div class="review-grid">
            ${p.rows.map(([i,l],v)=>t`<dl key=${v} class="review-item"><dt>${i}</dt><dd>${l}</dd></dl>`)}
          </div>
        </div>`)}
      <div style="text-align:center;margin-top:8px">
        <button type="button" class="btn btn-outline btn-sm" onClick=${r}>
          <i class="fas fa-edit" aria-hidden="true"></i> Edit Information
        </button>
      </div>
    </div>`}function aa({onDone:a}){const[e,r]=g("idle"),[s,d]=g(""),[o,c]=g(""),[p,f]=g(""),[i,l]=g(""),[v,w]=g(!1),[h,m]=g(!1),y=q(!1),E=A(async()=>{if(!y.current){y.current=!0,m(!0),l(""),c(""),d("");try{const x=await fetch("/api/liveness/session",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});if(!x.ok)throw new Error("Server error — could not generate challenge phrase.");const k=await x.json();d(k.session_id||""),c(k.challenge_phrase||"")}catch(x){l(x.message||"Could not reach server. Check your connection and retry.")}finally{m(!1),y.current=!1}}},[]),b=A(async()=>{if(!p.trim()){l("Please type the phrase shown above.");return}if(!s){l("No active session. Please retry.");return}w(!0),l("");try{const x=await fetch("/api/liveness/complete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({session_id:s,challenge_response:p.trim()})}),k=await x.json();if(!x.ok)throw new Error(k.detail||"Challenge validation failed.");r("passed"),a({passed:!0,token:k.liveness_token})}catch(x){const k=x.message||"Incorrect phrase. Please try again.";l(k),k.toLowerCase().includes("expired")&&(f(""),E())}finally{w(!1)}},[s,p,a,E]),L=A(async()=>{r("challenge_phrase"),f(""),l(""),await E()},[E]);return e==="passed"?t`
    <div class="liveness-done" role="status">
      <i class="fas fa-check-circle" style="font-size:2.5rem;color:#22c55e;margin-bottom:12px;display:block" aria-hidden="true"></i>
      <p style="color:#22c55e;font-weight:700;font-size:1rem">Identity Verified</p>
      <p style="color:#64748b;font-size:.82rem;margin-top:4px">Challenge phrase confirmed. Your identity is verified.</p>
    </div>`:e==="challenge_phrase"?t`
    <div class="liveness-card">
      <p style="font-weight:700;font-size:1rem;color:#fff;margin-bottom:4px">
        <i class="fas fa-shield-alt" style="color:var(--gold);margin-right:6px" aria-hidden="true"></i>Server Challenge Verification
      </p>
      <p style="font-size:.82rem;color:#94a3b8;margin-bottom:18px">
        Type the exact phrase displayed below — include every letter, digit and special character.
      </p>
      ${h?t`
        <div style="text-align:center;padding:28px 0">
          <i class="fas fa-spinner fa-spin" style="font-size:1.8rem;color:var(--gold);display:block;margin-bottom:10px" aria-hidden="true"></i>
          <p style="color:#94a3b8;font-size:.85rem">Generating secure challenge phrase…</p>
        </div>`:o?t`
        <div>
          <div style="background:rgba(255,215,0,.07);border:2px solid rgba(255,215,0,.35);border-radius:10px;padding:18px 20px;text-align:center;margin-bottom:18px" aria-live="polite">
            <p style="font-size:.7rem;color:#94a3b8;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:6px">Your one-time challenge phrase</p>
            <p style="font-size:1.35rem;font-weight:800;letter-spacing:3px;color:#f5b800;font-family:monospace;word-break:break-all">${o}</p>
          </div>
          <p style="font-size:.8rem;color:#94a3b8;margin-bottom:10px">Type it exactly — letters, digits <em>and</em> special characters (case-insensitive):</p>
          <input type="text" value=${p}
            onInput=${x=>f(x.target.value)}
            onKeyDown=${x=>{x.key==="Enter"&&!v&&b()}}
            placeholder="e.g. EAGLE@4-LION#72"
            autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"
            style="width:100%;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:12px 14px;color:#fff;font-size:1rem;font-family:monospace;letter-spacing:2px;text-transform:uppercase;outline:none;margin-bottom:${i?"8px":"14px"}"/>
          ${i?t`<p style="color:#f87171;font-size:.82rem;margin-bottom:12px" role="alert"><i class="fas fa-exclamation-triangle" aria-hidden="true"></i> ${i}</p>`:""}
          <button class="btn btn-gold btn-full" onClick=${b} disabled=${v||!p.trim()}>
            ${v?t`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Verifying…`:t`<i class="fas fa-check-circle" aria-hidden="true"></i> Confirm Phrase`}
          </button>
        </div>`:t`
        <div style="text-align:center;padding:14px 0">
          ${i?t`<p style="color:#f87171;font-size:.85rem;margin-bottom:16px" role="alert"><i class="fas fa-exclamation-triangle" aria-hidden="true"></i> ${i}</p>`:""}
          <button class="btn btn-gold" onClick=${E}><i class="fas fa-redo" aria-hidden="true"></i> Retry</button>
        </div>`}
    </div>`:t`
    <div class="liveness-card">
      <p style="font-weight:700;font-size:1rem;color:#fff;margin-bottom:4px">
        <i class="fas fa-shield-alt" style="color:var(--gold);margin-right:6px" aria-hidden="true"></i>Identity Verification
      </p>
      <p style="font-size:.82rem;color:#94a3b8;margin-bottom:18px">
        Our server will generate a unique one-time challenge phrase containing uppercase letters, digits and special characters. Type it exactly to verify your identity.
      </p>
      <div style="text-align:center;padding:20px 0 4px">
        <p style="font-size:.8rem;color:#64748b;margin-bottom:16px">
          <i class="fas fa-lock" style="color:var(--gold)" aria-hidden="true"></i> The phrase combines letters, numbers and symbols for enhanced security.
        </p>
        <button class="btn btn-gold" onClick=${L}>
          <i class="fas fa-shield-alt" aria-hidden="true"></i> Start Identity Check
        </button>
      </div>
    </div>`}function ta({email:a,code:e,onCode:r,onVerify:s,onResend:d,submitting:o,resending:c,error:p,success:f}){const i=q(null);return D(()=>{i.current&&i.current.focus()},[]),f?t`
    <div class="ev-overlay" role="dialog" aria-modal="true" aria-label="Email verified">
      <div class="ev-box">
        <div class="ev-icon done"><i class="fas fa-check-circle" aria-hidden="true"></i></div>
        <h2 style="color:#22c55e;font-size:1.3rem;font-weight:700;margin-bottom:8px">Email Verified!</h2>
        <p style="color:#94a3b8;font-size:.88rem">Redirecting you to sign in…</p>
      </div>
    </div>`:t`
    <div class="ev-overlay" role="dialog" aria-modal="true" aria-label="Verify your email">
      <div class="ev-box">
        <div class="ev-icon"><i class="fas fa-envelope-open-text" aria-hidden="true"></i></div>
        <h2 style="color:#fff;font-size:1.2rem;font-weight:700;margin-bottom:8px">Verify Your Email</h2>
        <p style="color:#94a3b8;font-size:.85rem;margin-bottom:20px">
          We sent a 6-digit code to<br/><strong style="color:#f5b800">${a}</strong>
        </p>
        <input ref=${i} class="ev-otp-input" type="text" inputmode="numeric" maxlength="6"
          placeholder="000000" autocomplete="one-time-code" value=${e}
          aria-label="6-digit verification code"
          onInput=${l=>r(l.target.value.replace(/\D/g,"").slice(0,6))}
          onKeyDown=${l=>{l.key==="Enter"&&e.length===6&&!o&&s()}}/>
        ${p?t`<p style="color:#f87171;font-size:.82rem;margin:10px 0 0" role="alert"><i class="fas fa-exclamation-triangle" aria-hidden="true"></i> ${p}</p>`:""}
        <button onClick=${s} disabled=${e.length!==6||o}
          style="margin-top:20px;width:100%;max-width:260px;padding:13px;border-radius:8px;border:none;background:#f5b800;color:#1e1e2f;font-size:.92rem;font-weight:700;font-family:inherit;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px">
          ${o?t`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Verifying…`:t`<i class="fas fa-check-circle" aria-hidden="true"></i> Verify Email`}
        </button>
        <p style="font-size:.8rem;color:#64748b;margin-top:16px">
          Didn't get the code?${" "}
          <button type="button" onClick=${d} disabled=${c}
            style="background:none;border:none;color:#f5b800;cursor:pointer;font-size:.8rem;font-weight:600;padding:0;font-family:inherit">
            ${c?"Sending…":"Resend code"}
          </button>
        </p>
      </div>
    </div>`}function ia({selectedRole:a,setSelectedRole:e,onNext:r}){return t`
    <div>
      <p class="page-title">Join EnejiStats</p>
      <p class="page-sub">Select your role to get started</p>
      <div class="role-grid" role="radiogroup" aria-label="Select your role">
        ${ae.map(s=>t`
          <div key=${s.id}
            class=${"role-card"+(a===s.id?" selected":"")}
            onClick=${()=>e(s.id)}
            role="radio"
            aria-checked=${a===s.id}
            tabIndex="0"
            onKeyDown=${d=>d.key==="Enter"&&e(s.id)}>
            <div class="check" aria-hidden="true"><i class="fas fa-check" style="font-size:.7rem"></i></div>
            <span class="role-icon" aria-hidden="true">${s.icon}</span>
            <h3>${s.label}</h3>
            <p>${s.desc}</p>
          </div>`)}
      </div>
      <button class="btn btn-gold btn-full" disabled=${!a} onClick=${r}>
        Continue <i class="fas fa-arrow-right" aria-hidden="true"></i>
      </button>
    </div>`}function sa({role:a,d:e,set:r,onNext:s,onBack:d,legalAccepted:o,setLegalAccepted:c,legalRecord:p,setLegalRecord:f,posMap:i,playerLevels:l,countries:v,allPositions:w}){var L,x;const[h,m]=g(!1),y=A(async k=>{const j=new Date().toISOString();let $={accepted:!0,accepted_at:j,version:"2.0"};if(k)try{const u=de(e,a),[I,F]=await Promise.all([we(k.termsText||k.termsHtml||""),we(k.privText||k.privHtml||"")]);$={...$,terms:{version:"2.0",accepted:!0,accepted_at:j,rendered_html:k.termsHtml||"",rendered_text:(k.termsText||"").trim(),hash_sha256:I},privacy:{version:"2.0",accepted:!0,accepted_at:j,rendered_html:k.privHtml||"",rendered_text:(k.privText||"").trim(),hash_sha256:F},signer:{full_name:u.fullName,email:u.email,phone:u.phone,user_type:u.userType,category:u.userCategory,business:u.businessName!=="N/A"?u.businessName:void 0},device:{user_agent:navigator.userAgent,platform:navigator.platform||"",language:navigator.language||"",timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||""}}}catch{}f($),c(!0),m(!1)},[e,a,c,f]),E=((L=ae.find(k=>k.id===a))==null?void 0:L.label)||a,b=()=>{switch(a){case"player":return t`<${Ue} d=${e} set=${r} posMap=${i} playerLevels=${l} countries=${v} allPositions=${w}/>`;case"club":return t`<${We} d=${e} set=${r} countries=${v}/>`;case"scout":return t`<${Ke} d=${e} set=${r} countries=${v}/>`;case"agent":return t`<${Je} d=${e} set=${r} countries=${v}/>`;case"dco":return t`<${Ze} d=${e} set=${r} countries=${v}/>`;case"supervisor":return t`<${Qe} d=${e} set=${r} countries=${v}/>`;default:return null}};return t`
    <div>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:20px">
        <span style="font-size:1.8rem" aria-hidden="true">${(x=ae.find(k=>k.id===a))==null?void 0:x.icon}</span>
        <div>
          <p class="form-heading" style="margin:0">Registering as: ${E}</p>
          <p style="font-size:.78rem;color:#64748b">Fields marked <span style="color:#ef4444" aria-label="required">*</span> are required</p>
        </div>
      </div>

      <${Ve} d=${e} set=${r} role=${a}/>
      ${b()}

      <div class="consent-block">
        <p class="consent-title">Consent & Agreements</p>
        <div style="display:flex;align-items:flex-start;gap:10px">
          <input type="checkbox" id="cb-legal" checked=${o}
            style="width:16px;height:16px;margin-top:3px;accent-color:var(--primary);flex-shrink:0"
            onChange=${k=>{k.target.checked?m(!0):c(!1)}}/>
          <label for="cb-legal" style="font-size:.88rem;color:#cbd5e1;cursor:pointer;line-height:1.5">
            I have read and accept the
            <button type="button" style="background:none;border:none;color:#f5b800;cursor:pointer;padding:0;text-decoration:underline;font-size:.88rem;font-family:inherit"
              onClick=${k=>{k.preventDefault(),m(!0)}}>
              Terms of Service & Privacy Policy
            </button>
            ${o?t`<i class="fas fa-check-circle" style="color:#22c55e;margin-left:6px" aria-label="Accepted" aria-hidden="true"></i>`:t`<span style="color:#ef4444;font-size:.74rem;display:block;margin-top:2px" role="status">Required before proceeding</span>`}
          </label>
        </div>
        <p style="font-size:.74rem;color:#64748b;margin-top:8px;padding-left:26px">
          By checking above you confirm you have read both our Terms of Service and Privacy Policy.
          <button type="button" style="background:none;border:none;color:#94a3b8;cursor:pointer;padding:0;font-size:.74rem;text-decoration:underline;font-family:inherit"
            onClick=${k=>{k.preventDefault(),window.open("/privacy-terms","_blank")}}>
            Open in new tab
          </button>
        </p>
      </div>

      <${Xe}
        open=${h}
        title="Terms of Service & Privacy Policy"
        fetchUrl="/privacy-terms"
        formData=${e}
        role=${a}
        onClose=${()=>m(!1)}
        onAccept=${y}/>

      <div class="btn-group">
        <button class="btn btn-outline" onClick=${d}><i class="fas fa-arrow-left" aria-hidden="true"></i> Back</button>
        <button class="btn btn-gold" onClick=${s} disabled=${!o||a==="club"&&!e.clubOfficeGps||(a==="scout"||a==="agent")&&!e.gps}>Next <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
      </div>
    </div>`}function oa({role:a,d:e,onBack:r,onSubmit:s,submitting:d,submitError:o,countries:c}){const[p,f]=g(!1),[i,l]=g(null),[v,w]=g(!1),h=()=>{if(!p){ee("Complete liveness verification first","error");return}w(!0)},m=()=>{d||w(!1)};return t`
    <div>
      <p class="form-heading">Identity Challenge & Review</p>
      <${aa} onDone=${y=>{f(!0),l((y==null?void 0:y.token)||null)}}/>
      <div style="margin-top:24px">
        <p style="font-size:.78rem;font-weight:700;color:var(--gold);text-transform:uppercase;letter-spacing:1.5px;margin-bottom:14px">Review Your Information</p>
        <${ea} role=${a} d=${e} onEdit=${r} countries=${c}/>
      </div>
      <div class="note-card" style="margin-bottom:24px">
        <p><strong>Once registered:</strong></p>
        <ul>
          <li>Check your email for a verification link.</li>
          <li>Club, Data-Collection Officer, and Supervisor accounts require admin review before full access.</li>
          <li>Your identity was verified via a secure, server-issued challenge phrase — no camera required.</li>
        </ul>
      </div>
      ${!v&&o?t`
        <div style="background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.3);border-radius:8px;padding:12px;margin-bottom:16px;font-size:.88rem;color:#f87171" role="alert">
          <i class="fas fa-exclamation-triangle" aria-hidden="true"></i> ${o}
        </div>`:""}
      <div class="btn-group">
        <button class="btn btn-outline" onClick=${r} disabled=${d}>
          <i class="fas fa-arrow-left" aria-hidden="true"></i> Back
        </button>
        <button class="btn btn-gold" disabled=${!p||d} onClick=${h}>
          <i class="fas fa-user-check" aria-hidden="true"></i> Create My Account
        </button>
      </div>
      ${v?t`
        <${ra}
          role=${a}
          email=${e.email||""}
          onCancel=${m}
          onConfirm=${()=>s(i)}
          submitting=${d}
          submitError=${o}/>`:""}
    </div>`}function ra({role:a,email:e,onCancel:r,onConfirm:s,submitting:d,submitError:o}){var i;const c=((i=ae.find(l=>l.id===a))==null?void 0:i.label)||a,p={club:"Club accounts require admin review before full platform access is granted. You will be notified once approved.",dco:"DCO accounts will be reviewed and assigned by a Supervisor before you can collect match data. You will be notified once approved.",supervisor:"Supervisor accounts will be reviewed by the admin team before you can oversee DCOs. You will be notified once approved."}[a],f={player:"your player profile will be live and visible to clubs and scouts on the platform",club:"your club registration will be submitted for admin review",scout:"you will be able to start scouting and filing match reports on the platform",agent:"your agent profile will be visible to players and clubs on the platform",dco:"your DCO application will be submitted for Supervisor review and assignment",supervisor:"your Supervisor application will be submitted for admin review"}[a]||"your account will be activated";return D(()=>{const l=v=>{v.key==="Escape"&&!d&&r()};return window.addEventListener("keydown",l),()=>window.removeEventListener("keydown",l)},[d,r]),t`
    <div class="csm-overlay" role="dialog" aria-modal="true" aria-label="Confirm registration"
      onClick=${l=>{l.target===l.currentTarget&&!d&&r()}}>
      <div class="csm-card">
        <div class="csm-head">
          <div style="width:62px;height:62px;border-radius:50%;background:rgba(245,184,0,.12);border:2px solid rgba(245,184,0,.5);display:flex;align-items:center;justify-content:center;margin:0 auto 14px">
            <i class="fas fa-paper-plane" style="font-size:1.55rem;color:#f5b800" aria-hidden="true"></i>
          </div>
          <h2 style="color:#fff;font-size:1.18rem;font-weight:700;margin-bottom:8px">
            Ready to submit your registration?
          </h2>
          <p style="color:#94a3b8;font-size:.85rem;margin:0;line-height:1.6">
            Your <strong style="color:#f5b800">${c}</strong> account will be created and a verification email
            will be sent to <strong style="color:#f5b800">${e||"your email address"}</strong>.
          </p>
        </div>
        <div class="csm-body">
          <div class="csm-next-box">
            <p style="font-size:.78rem;color:#4ade80;font-weight:700;margin-bottom:9px">
              <i class="fas fa-list-check" aria-hidden="true"></i>  What will happen next?
            </p>
            <ol style="font-size:.82rem;color:#94a3b8;line-height:1.95;padding-left:18px;margin:0">
              <li>
                A <strong style="color:#e2e8f0">verification link</strong> will be sent to
                <strong style="color:#f5b800">${e||"your email address"}</strong>
              </li>
              <li>Click <em style="color:#e2e8f0">Verify My Email</em> — it will open in a new tab</li>
              <li>Once verified, <span style="color:#e2e8f0">${f}</span></li>
              <li>Return here and sign in to access your dashboard</li>
            </ol>
          </div>
          ${p?t`
            <div class="csm-review-note">
              <i class="fas fa-clock" style="color:#f5b800;margin-right:6px" aria-hidden="true"></i>
              <strong style="color:#f5b800">Pending Review —</strong> ${p}
            </div>`:""}
          <p class="csm-expiry">
            <i class="fas fa-hourglass-half" aria-hidden="true"></i> 
            The verification link will expire in <strong style="color:#94a3b8">24 hours</strong>.
            Check your spam folder if it doesn't arrive.
          </p>
          ${o?t`
            <div style="background:rgba(239,68,68,.08);border:1px solid rgba(239,68,68,.3);border-radius:8px;padding:12px;margin-top:14px;font-size:.85rem;color:#f87171;line-height:1.5" role="alert">
              <i class="fas fa-exclamation-triangle" aria-hidden="true"></i> ${o}
            </div>`:""}
        </div>
        <div class="csm-foot">
          <button class="btn btn-outline" onClick=${r} disabled=${d}
            aria-label="Cancel and go back to review">
            <i class="fas fa-times" aria-hidden="true"></i> Cancel
          </button>
          <button class="btn btn-gold" onClick=${s} disabled=${d}
            aria-label="Confirm and submit registration">
            ${d?t`<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Creating account…`:t`<i class="fas fa-paper-plane" aria-hidden="true"></i> Confirm & Submit`}
          </button>
        </div>
      </div>
    </div>`}function la({role:a,userData:e}){var d;const r=((d=ae.find(o=>o.id===a))==null?void 0:d.label)||a,s=(e==null?void 0:e.email)||"";return t`
    <div style="text-align:center;padding:40px 20px">
      <div style="width:84px;height:84px;border-radius:50%;background:rgba(34,197,94,.12);border:3px solid #22c55e;display:flex;align-items:center;justify-content:center;margin:0 auto 22px" role="img" aria-label="Success">
        <i class="fas fa-envelope-open-text" style="font-size:2.2rem;color:#22c55e" aria-hidden="true"></i>
      </div>
      <h2 style="color:#fff;font-size:1.55rem;margin-bottom:12px">Check Your Email!</h2>
      <p style="color:#94a3b8;margin-bottom:8px">
        Your <strong style="color:#f5b800">${r}</strong> account has been created successfully.
      </p>
      <p style="color:#94a3b8;font-size:.88rem;margin-bottom:8px">
        A <strong style="color:#e2e8f0">verification link</strong> has been sent to
        ${s?t`<strong style="color:#f5b800">${s}</strong>`:"your email address"}.
      </p>
      <p style="color:#94a3b8;font-size:.84rem;margin-bottom:24px">
        Click the link in that email to activate your account. The link expires in <strong style="color:#e2e8f0">24 hours</strong>.
      </p>
      <div style="background:rgba(34,197,94,.07);border:1px solid rgba(34,197,94,.25);border-radius:10px;padding:16px 20px;margin:0 auto 24px;max-width:380px;text-align:left">
        <p style="font-size:.8rem;color:#4ade80;font-weight:700;margin-bottom:8px">
          <i class="fas fa-info-circle" aria-hidden="true"></i> What happens next?
        </p>
        <ol style="font-size:.82rem;color:#94a3b8;line-height:1.9;padding-left:18px;margin:0">
          <li>Open the verification email in your inbox (check spam too)</li>
          <li>Click <em style="color:#e2e8f0">Verify My Email</em> — it opens in a new tab</li>
          <li>Once verified you will receive a welcome email with your account details</li>
          <li>Return here and sign in to access your dashboard</li>
        </ol>
      </div>
      <a href="/login" class="btn btn-gold btn-full" style="max-width:300px;margin:0 auto 12px;display:flex">
        <i class="fas fa-sign-in-alt" aria-hidden="true"></i> Go to Sign In
      </a>
      <p style="font-size:.76rem;color:#475569;margin-top:12px">
        Didn't receive it? Check your spam folder or contact
        <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a>
      </p>
    </div>`}function na(){const[a,e]=g(1),[r,s]=g(null),[d,o]=g({country:"NG"}),[c,p]=g(!1),[f,i]=g(null),[l,v]=g(!1),[w,h]=g(""),[m,y]=g(!1),[E,b]=g(null),[L,x]=g(null),[k,j]=g(""),[$,u]=g(""),[I,F]=g(!1),[G,_]=g(!1),[z,C]=g(!1),{posMap:W,playerLevels:T,countries:R,allPositions:H}=he(),Q=A((B,n)=>o(Y=>({...Y,[B]:n})),[]);D(()=>{const n=new URLSearchParams(window.location.search).get("role");n&&ae.some(Y=>Y.id===n)&&(s(n),e(2))},[]);const me=A(B=>{var U,V,Ee,Ge;const n=d,Y={role:r,email:n.email,password:n.password,phone:n.phone,whatsapp:n.samePhone?n.phone:n.whatsapp,country:n.country,state:n.state,lga:n.lga,province:n.province||"",county:n.county||"",liveness_verified:!0,liveness_token:B||"lv_"+Date.now().toString(36),gps_lat:(U=n.gps)==null?void 0:U.lat,gps_lng:(V=n.gps)==null?void 0:V.lng,terms_accepted_at:f?f.accepted_at||new Date().toISOString():new Date().toISOString(),legal_acceptance:f||{accepted:!0,accepted_at:new Date().toISOString(),version:"2.0"}};switch(r){case"player":return{...Y,player_level:n.playerLevel,first_name:n.firstName,middle_name:n.middleName,last_name:n.lastName,dob:n.dob,dob_visible:n.dobVisible||!1,gender:n.gender,height:n.height,weight:n.weight,nationality:n.nationality,dominant_foot:n.dominantFoot,position_category:ke(n.preferredPosition),preferred_position:n.preferredPosition,secondary_positions:(n.secondaryPositions||[]).filter(pa=>pa!==n.preferredPosition),club_id:n.clubId,current_club:n.currentClub,detailed_address:n.detailedAddress};case"club":return{...Y,full_name:n.fullName,club_level:n.clubLevel,club_name:n.clubName,club_nickname:n.clubNickname,city:n.city||"",founded:n.founded,stadium:n.primaryGround&&(n.primaryGround.venue_name||n.primaryGround.name)||"",stadium_address:n.stadiumAddress||n.primaryGround&&(n.primaryGround.full_address||n.primaryGround.address)||"",stadium_gps_lat:n.primaryGround&&(n.primaryGround.gps_lat||n.primaryGround.gps&&n.primaryGround.gps.lat)||null,stadium_gps_lng:n.primaryGround&&(n.primaryGround.gps_lng||n.primaryGround.gps&&n.primaryGround.gps.lng)||null,primary_ground_id:n.primaryGround&&(n.primaryGround._id||n.primaryGround.venue_id)||"",club_office_gps_lat:((Ee=n.clubOfficeGps)==null?void 0:Ee.lat)||null,club_office_gps_lng:((Ge=n.clubOfficeGps)==null?void 0:Ge.lng)||null,has_secondary_stadium:!!n.secondaryGround,stadium2:n.secondaryGround&&(n.secondaryGround.venue_name||n.secondaryGround.name)||"",stadium2_address:n.secondaryGround&&n.secondaryGround.full_address||"",stadium_gps2_lat:n.secondaryGround&&(n.secondaryGround.gps_lat||n.secondaryGround.gps&&n.secondaryGround.gps.lat)||null,stadium_gps2_lng:n.secondaryGround&&(n.secondaryGround.gps_lng||n.secondaryGround.gps&&n.secondaryGround.gps.lng)||null,secondary_ground_id:n.secondaryGround&&(n.secondaryGround._id||n.secondaryGround.venue_id)||"",club_email:n.clubEmail,club_phone:n.clubPhone,website:n.website,is_registered:n.isRegistered||"",cac_number:n.isRegistered==="registered"&&n.cacNumber||""};case"scout":return{...Y,full_name:n.fullName,dob:n.dob,nationality:n.nationality,gender:n.gender,affiliation_type:n.affiliationType,affiliated_club:n.affiliatedClub,role_in_org:n.roleInOrg,operating_region:n.operatingRegion,years_experience:n.yearsExperience,specialization:n.specialization,linkedin:n.linkedin,instagram:n.instagram,bio:n.bio,detailed_address:n.detailedAddress};case"agent":return{...Y,full_name:n.agentType==="individual"?[n.firstName,n.lastName].filter(Boolean).join(" ")||n.fullName:n.agencyName||n.fullName,account_type:n.agentType,dob:n.dob,nationality:n.nationality,gender:n.gender,fifa_license:n.fifaLicense,agency_name:n.agencyName,registration_number:n.registrationNumber,country_of_registration:n.countryOfRegistration,website:n.website,instagram:n.instagram,linkedin:n.linkedin,years_experience:n.yearsExperience,bio:n.bio,detailed_address:n.detailedAddress};case"dco":return{...Y,full_name:n.fullName,dob:n.dob,gender:n.gender,languages:(n.languages||[]).join(", "),education_level:n.educationLevel,applicant_type:"dco",detailed_address:n.detailedAddress};case"supervisor":return{...Y,full_name:n.fullName,dob:n.dob,gender:n.gender,languages:(n.languages||[]).join(", "),states_of_operation:n.statesOfOp||[],years_experience:n.yearsExperience,education_level:n.educationLevel,applicant_type:"supervisor",detailed_address:n.detailedAddress};default:return Y}},[r,d]),Le=A(async()=>{if(!(!L||k.length!==6)){F(!0),u("");try{const B=await fetch("/api/auth/verify-registration-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({user_id:L.user_id,role:L.role,otp:k})}),n=await B.json();if(!B.ok)throw new Error(n.detail||"Verification failed. Please try again.");C(!0),ee("Email verified! Welcome to EnejiStats.","success"),setTimeout(()=>{x(null),C(!1),j(""),b(L),y(!0)},1500)}catch(B){u(B.message||"Invalid code. Please try again.")}finally{F(!1)}}},[L,k]),Ce=A(async()=>{if(L){_(!0),u("");try{const B=await fetch("/api/auth/resend-registration-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({user_id:L.user_id,role:L.role})}),n=await B.json();if(!B.ok)throw new Error(n.detail||"Could not resend code.");ee("New code sent to your email.","info"),j("")}catch(B){u(B.message||"Could not resend code. Please wait and try again.")}finally{_(!1)}}},[L]),ca=A(async B=>{v(!0),h("");{const U=d;if(!U.country){h("Country is required. Please select your country."),v(!1);return}if(!U.state){h("State / Region is required. Please select your state."),v(!1);return}if(!U.lga){h("LGA / Local area is required. Please select your local area."),v(!1);return}if(r!=="club"&&!(U.detailedAddress||"").trim()){h("Street / detailed address is required."),v(!1);return}if(r==="club"&&!U.primaryGround){h("Primary Ground is required — select a registered venue from the Club form."),v(!1);return}if(r==="club"&&!U.city){h("City / District is required. Please enter the city or district name in the Location section."),v(!1);return}if(r==="club"&&!U.clubOfficeGps){h("Club Office / Location GPS is required. Please capture your GPS coordinates."),v(!1);return}if((r==="scout"||r==="agent"||r==="dco"||r==="supervisor")&&!U.gps){h("GPS location is required. Please capture your GPS coordinates."),v(!1);return}}const n=me(B),Y=new FormData;Object.entries(n).forEach(([U,V])=>{V!=null&&Y.append(U,Array.isArray(V)||typeof V=="object"?JSON.stringify(V):V)}),d.profilePhoto&&Y.append("photo",d.profilePhoto),d.logo&&Y.append("logo",d.logo),d.cv&&Y.append("cv",d.cv);try{const U=await fetch("/api/auth/register",{method:"POST",body:Y,credentials:"include"});let V;try{V=await U.json()}catch{V={}}if(!U.ok)throw new Error(V.detail||V.message||"Registration failed. Please try again.");V.requires_otp?(x({user_id:V.user_id,role:V.role,email:V.email,name:V.name}),j(""),u(""),C(!1),ee("Account created! Enter the 6-digit code sent to your email.","success")):(b(V),y(!0),ee("Account created! Please verify your email to continue.","success"))}catch(U){h(U.message||"Something went wrong — please try again.")}finally{v(!1)}},[me,d]),da=()=>{if(m)return t`<${la} role=${r} userData=${E}/>`;switch(a){case 1:return t`<${ia} selectedRole=${r} setSelectedRole=${s} onNext=${()=>e(2)}/>`;case 2:return t`<${sa} role=${r} d=${d} set=${Q}
                  onNext=${()=>e(3)} onBack=${()=>e(1)}
                  legalAccepted=${c} setLegalAccepted=${p}
                  legalRecord=${f} setLegalRecord=${i}
                  posMap=${W} playerLevels=${T} countries=${R} allPositions=${H}/>`;case 3:return t`<${oa} role=${r} d=${d}
                  onBack=${()=>e(2)} onSubmit=${ca}
                  submitting=${l} submitError=${w} countries=${R}/>`}};return t`
    <div>
      ${L?t`<${ta}
        email=${L.email}
        code=${k}
        onCode=${B=>{j(B),u("")}}
        onVerify=${Le}
        onResend=${Ce}
        submitting=${I}
        resending=${G}
        error=${$}
        success=${z}
      />`:null}
      <${xe}/>
      <div class="auth-layout">
        <aside class="brand-panel" aria-label="Platform features">
          <${Z} size=${36}/>
          <h2>Africa's Trusted<br/>Football Data Platform</h2>
          <p>Join thousands of players, clubs, scouts, and agents using verified data to connect talent with opportunity across Africa.</p>
          <ul class="bp-features">
            ${[["chart-line","Data-driven player statistics"],["shield-alt","Verified identities & liveness check"],["globe-africa","Pan-African talent network"],["handshake","Secure agent-player connections"],["trophy","Leaderboards & rankings"],["lock","Your data, always protected"]].map(([B,n],Y)=>t`
              <li key=${Y}><i class=${"fas fa-"+B} aria-hidden="true"></i><span dangerouslySetInnerHTML=${{__html:n}}></span></li>`)}
          </ul>
          <p class="tagline">"Tracking talent with precision, integrity and reliability."</p>
        </aside>
        <div class="form-panel">
          <div class="form-card">
            ${m?null:t`<${De} current=${a-1}/>`}
            ${da()}
            ${m?"":t`
  <div class="auth-links">
    <span class="auth-links-text">Already have an account?</span>
    <a href="/login" class="auth-link">Sign in</a>
    <span class="auth-divider" aria-hidden="true"></span>
    <a href="/forgot-password" class="auth-link">Forgot password?</a>
  </div>`}
          </div>
        </div>
      </div>
      <${_e}/>
      <${S}/>
    </div>`}P(t`<${na}/>`,document.getElementById("app"))})();"serviceWorker"in navigator&&window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js",{scope:"/"}).then(function(O){O.addEventListener("updatefound",function(){var P=O.installing;P&&P.addEventListener("statechange",function(){P.state==="installed"&&navigator.serviceWorker.controller&&P.postMessage({type:"SKIP_WAITING"})})})}).catch(function(O){console.warn("SW registration failed (non-fatal):",O)}),navigator.serviceWorker.addEventListener("controllerchange",function(){window.location.reload()})});
