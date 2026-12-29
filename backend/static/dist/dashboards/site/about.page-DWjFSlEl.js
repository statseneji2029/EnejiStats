import{h as O,p as E,a as j}from"./htm.module-ColuG08O.js";import{u as D}from"./live-CWmC00by.js";(function(){const{h:_,render:$}=E,{useState:p,useEffect:b,useRef:m}=j,o=O.bind(_),w=new Date().getFullYear();function v(){return o`<a href="/" style=${{textDecoration:"none",display:"inline-block",verticalAlign:"middle"}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`}function k(){const[a,r]=p(!1);return o`
      <header class="site-header">
        <div class="header-stripe"/>
        <div class="header-inner">
          <${v}/>
          <nav class="nav-desktop">
            <a href="/">Home</a>
            <a href="/about" class="active">About</a>
            <a href="/livescore">Livescore</a>
            <div class="dropdown">
              <a href="#">Stats Area <i class="fas fa-chevron-down" style="font-size:0.65rem"/></a>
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
          <button class="hamburger" onClick=${()=>r(!0)}>
            <span/><span/><span/>
          </button>
        </div>
        <div class=${"mobile-nav"+(a?" open":"")}>
          <div class="mobile-nav-top">
            <${v}/><button class="close-btn" onClick=${()=>r(!1)}><i class="fas fa-times"/></button>
          </div>
          ${["/","/about","/livescore","/browse","/leaderboard","/competitions","/pricing","/contact","/register"].map((s,n)=>o`<a key=${n} href=${s} onClick=${()=>r(!1)} style=${n===8?"color:var(--gold);font-weight:700":""}>${["Home","About","Livescore","Browse","Leaderboard","Competitions & Trials","Pricing","Contact","Register / Sign In"][n]}</a>`)}
        </div>
      </header>`}function A(){return o`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${v}/>
          <p style="margin-top:0.75rem">Nigeria's trusted football data platform. Built in Nigeria. Designed for African football.</p>
          <div class="social-row">
            <a href="#"><i class="fab fa-x-twitter"/></a>
            <a href="#"><i class="fab fa-facebook-f"/></a>
            <a href="#"><i class="fab fa-instagram"/></a>
            <a href="#"><i class="fab fa-linkedin-in"/></a>
            <a href="#"><i class="fab fa-youtube"/></a>
          </div>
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
            <li><span style="color:var(--muted)"><i class="fas fa-location-dot" style="width:16px"/> Lagos, Nigeria</span></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${w} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`}function f({target:a,label:r}){const[s,n]=p(0),e=m();return b(()=>{const h=new IntersectionObserver(([u])=>{if(u.isIntersecting){let c=null;const d=t=>{c||(c=t);const i=Math.min((t-c)/1500,1);n(Math.floor(i*a)),i<1&&requestAnimationFrame(d)};requestAnimationFrame(d),h.unobserve(u.target)}},{threshold:.4});return e.current&&h.observe(e.current),()=>h.disconnect()},[a]),o`<div class="stat-item" ref=${e}>
      <h2>${s.toLocaleString()}+</h2>
      <p>${r}</p>
    </div>`}function S({member:a}){const[r,s]=p(!1),n=String((a==null?void 0:a.name)||"Team member").trim(),e=String((a==null?void 0:a.bio)||(a==null?void 0:a.desc)||(a==null?void 0:a.description)||"").trim(),h=String((a==null?void 0:a.role)||(a==null?void 0:a.position)||"Team member").trim(),u=(a==null?void 0:a.photo_url)||(a==null?void 0:a.photo)||(a==null?void 0:a.picture)||(a==null?void 0:a.avatar)||(a==null?void 0:a.profile_photo)||"",c=n.split(/\s+/).filter(Boolean).slice(0,2).map(d=>d[0]).join("").toUpperCase()||"TM";return o`<article class="team-card">
       <div class="team-photo" aria-label=${n+" photo"}>
         ${u&&!r?o`<img src=${u} alt=${n} loading="lazy" onError=${()=>s(!0)}/>`:o`<span>${c}</span>`}
       </div>
       <div class="team-text">
         <h3>${n}</h3>
         <span class="role">${h}</span>
         <div class="team-bio">${e||"Biography not available."}</div>
       </div>
     </article>`}const C=(a,r=[])=>{try{const s=typeof a=="string"?JSON.parse(a):a;return Array.isArray(s)?s:r}catch{return r}},g=a=>{const r=Number(String(a!=null?a:0).replace(/,/g,""));return Number.isFinite(r)?Math.max(0,r):0},y=[{id:"players",label:"Players",icon:"fa-futbol",heading:"For Players",points:["Create a verified public profile with live match statistics","Get discovered by scouts and clubs across Africa","Track your performance history across all competitions","Earn a Data Scout rating based on verified match data"],cta:"/register?role=player"},{id:"clubs",label:"Clubs",icon:"fa-shield-halved",heading:"For Clubs",points:["Monitor your full squad performance in real-time","Request verified match data for any fixture","Compare your squad against other clubs in your league","Find new talent through our scouting network"],cta:"/register?role=club"},{id:"scouts",label:"Scouts",icon:"fa-binoculars",heading:"For Scouts",points:["Access verified stats for players across Nigeria and Africa","Filter players by position, age, height, and performance score","Generate professional scouting reports","Connect directly with clubs and agents"],cta:"/register?role=scout"},{id:"agents",label:"Agents",icon:"fa-handshake",heading:"For Agents",points:["Manage up to 10 player profiles from your dashboard","Track each client's verified performance data","Showcase your players with professional PDF reports","Commission tracking and payment management"],cta:"/register?role=agent"}],T={hero_title:"About EnejiStats",hero_subtitle:"Nigeria's trusted football data platform. Tracking talent with precision, integrity and reliability.",mission_heading:"Our Mission",mission_intro:"Three pillars drive everything we build at EnejiStats.",mission_cards:[{icon:"fa-crosshairs",title:"Precision",desc:"Every stat is verified by trained Data Collection Officers and reviewed by supervisors before publication."},{icon:"fa-shield-halved",title:"Integrity",desc:"We do not manipulate data. Verified badges only appear when data has passed our multi-stage review process."},{icon:"fa-rotate",title:"Reliability",desc:"Live leaderboards, real-time updates, and 99%+ platform uptime so you can trust the data when it matters most."}],story_heading:"Our Story",story_paragraphs:["EnejiStats was born out of a simple but powerful frustration: African football is full of exceptional talent that the world never gets to see — not because the players are not good enough, but because there is no reliable, verified data to prove it.","Founded in Lagos, Nigeria, we set out to build Nigeria's trusted football data platform. Our proprietary Data Collection Officer (DCO) network now spans multiple Nigerian states, with trained officers attending matches, collecting granular performance data, and submitting it for supervisor review.","The result is a growing database of verified match statistics — goals, assists, tackles, passes, saves, and more — for players across the grassroots and professional levels. This data powers our live leaderboards, public player profiles, and scouting tools.","We believe African talent deserves the same quality of data infrastructure that exists in European football. EnejiStats is how we build that future — one verified match report at a time."],what_we_do_heading:"What We Do",what_we_do_tabs:y,values_heading:"Our Values",values:[{icon:"fa-star",title:"Excellence",desc:"We hold every data point to the highest standard of accuracy and professionalism."},{icon:"fa-users",title:"Community",desc:"We exist to serve the African football community — players, clubs, scouts, and fans."},{icon:"fa-lightbulb",title:"Innovation",desc:"We continuously improve our platform to stay ahead of the needs of modern football."},{icon:"fa-handshake",title:"Trust",desc:"Every verified badge represents a promise we have kept to players and clubs."}],team_heading:"The Team",team_intro:"Passionate about football, data, and African talent.",team:[{name:"Chukwuemeka Eneji",role:"Founder & CEO",bio:"Former football analyst with 10+ years in African football scouting and data management.",photo_url:""},{name:"Adaeze Okonkwo",role:"Head of Data Operations",bio:"Oversees the DCO network and ensures data integrity across all match reports.",photo_url:""},{name:"Biodun Adeyemi",role:"CTO",bio:"Full-stack engineer with expertise in real-time sports data systems and analytics platforms.",photo_url:""}],stats_players_label:"Players Registered",stats_clubs_label:"Clubs Onboarded",stats_matches_label:"Matches Tracked",stats_data_scouts_label:"Active Data Scouts",cta_title:"Ready to Join Nigeria's Football Data Revolution?",cta_text:"Register free today and start tracking your football journey with verified data.",cta_button_text:"Get Started Free",cta_contact_text:"Contact Us"};function x(){const[a,r]=p("players"),[s,n]=p(null),[e,h]=p(T),u=D(["players","clubs","matches","stat_submissions","page_content"],8e3);b(()=>{fetch("/api/public/stats").then(t=>t.ok?t.json():Promise.reject()).then(n).catch(()=>n(t=>t||{players:0,clubs:0,matches:0,data_scouts:0})),fetch("/api/public/about").then(t=>t.ok?t.json():Promise.reject()).then(t=>{const i=(l,F)=>Array.isArray(l)?l:C(l,F);h(l=>({...l,...t,mission_cards:i(t.mission_cards,l.mission_cards),story_paragraphs:i(t.story_paragraphs,l.story_paragraphs),what_we_do_tabs:i(t.what_we_do_tabs,l.what_we_do_tabs),values:i(t.values,l.values),team:i(t.team,l.team)}))}).catch(()=>{})},[u]);const c=e.what_we_do_tabs||y,d=c.find(t=>t.id===a)||c[0]||{icon:"fa-circle-info",heading:"More",points:[],cta:"/register"};return o`<div>
      <${k}/>

      <section class="hero">
        <div class="container" style="position:relative;z-index:1">
           <h1>${e.hero_title}</h1>
           <p>${e.hero_subtitle}</p>
        </div>
      </section>

      <!-- MISSION -->
      <section class="section section-alt">
        <div class="container">
           <h2 class="section-title">${e.mission_heading}</h2>
           <p class="section-sub">${e.mission_intro}</p>
          <div class="grid-3">
             ${(e.mission_cards||[]).map((t,i)=>o`<div key=${i} class="mission-card">
              <i class=${"fas "+t.icon}/>
              <h3>${t.title}</h3>
              <p>${t.desc}</p>
            </div>`)}
          </div>
        </div>
      </section>

      <!-- STORY -->
      <section class="section">
        <div class="container">
           <h2 class="section-title">${e.story_heading}</h2>
          <div class="story-content">
             ${(e.story_paragraphs||[]).map((t,i)=>o`<p key=${i}>${t}</p>`)}
          </div>
        </div>
      </section>

      <!-- WHAT WE DO -->
      <section class="section section-alt">
        <div class="container">
           <h2 class="section-title">${e.what_we_do_heading}</h2>
          <div style="max-width:800px;margin:0 auto">
            <div class="tabs-list">
               ${c.map(t=>o`<button key=${t.id} class=${"tab-btn"+(a===t.id?" active":"")} onClick=${()=>r(t.id)}>
                <i class=${"fas "+t.icon}/> ${t.label}
              </button>`)}
            </div>
            <div class="tab-panel">
              <h3><i class=${"fas "+d.icon}/> ${d.heading}</h3>
              <ul>${d.points.map((t,i)=>o`<li key=${i}>${t}</li>`)}</ul>
              <a href=${d.cta} class="btn-cta">Get Started →</a>
            </div>
          </div>
        </div>
      </section>

      <!-- VALUES -->
      <section class="section">
        <div class="container">
          <h2 class="section-title">${e.values_heading}</h2>
          <div class="grid-4">
             ${(e.values||[]).map((t,i)=>o`<div key=${i} class="value-card">
              <i class=${"fas "+t.icon}/>
              <h3>${t.title}</h3>
              <p>${t.desc}</p>
            </div>`)}
          </div>
        </div>
      </section>

      <!-- STATS BAND -->
      <section class="stats-band">
        <div class="container stats-grid">
           <${f} target=${g(s==null?void 0:s.players)} label=${e.stats_players_label}/>
           <${f} target=${g(s==null?void 0:s.clubs)} label=${e.stats_clubs_label}/>
           <${f} target=${g(s==null?void 0:s.matches)} label=${e.stats_matches_label}/>
           <${f} target=${g(s==null?void 0:s.data_scouts)} label=${e.stats_data_scouts_label}/>
        </div>
      </section>

      <!-- TEAM -->
      <section class="section section-alt">
        <div class="container">
           <h2 class="section-title">${e.team_heading}</h2>
           <p class="section-sub">${e.team_intro}</p>
          <div class="team-grid">
             ${(e.team||[]).map((t,i)=>o`<${S} key=${t.id||i} member=${t}/>`)}
          </div>
        </div>
      </section>

      <!-- CTA -->
      <section class="contact-cta">
        <div class="container">
           <h2>${e.cta_title}</h2>
           <p>${e.cta_text}</p>
           <a href="/register" class="btn-gold"><i class="fas fa-user-plus"/> ${e.cta_button_text}</a>
          <span style="display:inline-block;width:1rem"/>
           <a href="/contact" class="btn-gold" style="background:transparent;border:2px solid var(--gold);color:var(--gold)">${e.cta_contact_text}</a>
        </div>
      </section>

      <${A}/>
    </div>`}$(o`<${x}/>`,document.getElementById("app"))})();
