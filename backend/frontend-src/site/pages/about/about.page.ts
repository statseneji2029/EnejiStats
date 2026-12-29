// @ts-nocheck
/**
 * EnejiStats — About page.
 *
 * Moved from the inline script of templates/about.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './about.css';
import { useLiveVersion } from '../../lib/live';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useRef}=preactHooks;
  const html=htm.bind(h);
  const year=new Date().getFullYear();

  function Logo(){
    return html`<a href="/" style=${{textDecoration:'none',display:'inline-block',verticalAlign:'middle'}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`;
  }

  function Header(){
    const [open,setOpen]=useState(false);
    return html`
      <header class="site-header">
        <div class="header-stripe"/>
        <div class="header-inner">
          <${Logo}/>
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
          <button class="hamburger" onClick=${()=>setOpen(true)}>
            <span/><span/><span/>
          </button>
        </div>
        <div class=${'mobile-nav'+(open?' open':'')}>
          <div class="mobile-nav-top">
            <${Logo}/><button class="close-btn" onClick=${()=>setOpen(false)}><i class="fas fa-times"/></button>
          </div>
          ${['/','/about','/livescore','/browse','/leaderboard','/competitions','/pricing','/contact','/register'].map((href,i)=>{
            const labels=['Home','About','Livescore','Browse','Leaderboard','Competitions & Trials','Pricing','Contact','Register / Sign In'];
            return html`<a key=${i} href=${href} onClick=${()=>setOpen(false)} style=${i===8?'color:var(--gold);font-weight:700':''}>${labels[i]}</a>`;
          })}
        </div>
      </header>`;
  }

  function Footer(){
    return html`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${Logo}/>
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
        <span>© ${year} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`;
  }

  /* ANIMATED COUNTER */
  function AnimatedCounter({target,label}){
    const [count,setCount]=useState(0);
    const ref=useRef();
    useEffect(()=>{
      const obs=new IntersectionObserver(([e])=>{
        if(e.isIntersecting){
          let start=null;
          const animate=ts=>{
            if(!start)start=ts;
            const p=Math.min((ts-start)/1500,1);
            setCount(Math.floor(p*target));
            if(p<1)requestAnimationFrame(animate);
          };
          requestAnimationFrame(animate);
          obs.unobserve(e.target);
        }
      },{threshold:0.4});
      if(ref.current)obs.observe(ref.current);
      return()=>obs.disconnect();
    },[target]);
    return html`<div class="stat-item" ref=${ref}>
      <h2>${count.toLocaleString()}+</h2>
      <p>${label}</p>
    </div>`;
  }

   function TeamMember({member}){
     const [imageFailed,setImageFailed]=useState(false);
     const name=String(member?.name||'Team member').trim();
     const bio=String(member?.bio||member?.desc||member?.description||'').trim();
     const role=String(member?.role||member?.position||'Team member').trim();
     const photo=member?.photo_url||member?.photo||member?.picture||member?.avatar||member?.profile_photo||'';
     const initials=name.split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase()||'TM';
     return html`<article class="team-card">
       <div class="team-photo" aria-label=${name+' photo'}>
         ${photo&&!imageFailed
           ? html`<img src=${photo} alt=${name} loading="lazy" onError=${()=>setImageFailed(true)}/>`
           : html`<span>${initials}</span>`}
       </div>
       <div class="team-text">
         <h3>${name}</h3>
         <span class="role">${role}</span>
         <div class="team-bio">${bio||'Biography not available.'}</div>
       </div>
     </article>`;
   }

   const parseJsonValue=(value,fallback=[])=>{
     try{
       const parsed=typeof value==='string'?JSON.parse(value):value;
       return Array.isArray(parsed)?parsed:fallback;
     }catch(e){return fallback;}
   };

   const statNumber=value=>{
     const n=Number(String(value??0).replace(/,/g,''));
     return Number.isFinite(n)?Math.max(0,n):0;
   };

  const TABS=[
    {id:'players',label:'Players',icon:'fa-futbol',heading:'For Players',points:['Create a verified public profile with live match statistics','Get discovered by scouts and clubs across Africa','Track your performance history across all competitions','Earn a Data Scout rating based on verified match data'],cta:'/register?role=player'},
    {id:'clubs',label:'Clubs',icon:'fa-shield-halved',heading:'For Clubs',points:['Monitor your full squad performance in real-time','Request verified match data for any fixture','Compare your squad against other clubs in your league','Find new talent through our scouting network'],cta:'/register?role=club'},
    {id:'scouts',label:'Scouts',icon:'fa-binoculars',heading:'For Scouts',points:['Access verified stats for players across Nigeria and Africa','Filter players by position, age, height, and performance score','Generate professional scouting reports','Connect directly with clubs and agents'],cta:'/register?role=scout'},
    {id:'agents',label:'Agents',icon:'fa-handshake',heading:'For Agents',points:['Manage up to 10 player profiles from your dashboard','Track each client\'s verified performance data','Showcase your players with professional PDF reports','Commission tracking and payment management'],cta:'/register?role=agent'},
  ];

  const ABOUT_DEFAULTS={
    hero_title:'About EnejiStats',
    hero_subtitle:"Nigeria's trusted football data platform. Tracking talent with precision, integrity and reliability.",
     mission_heading:'Our Mission',
    mission_intro:'Three pillars drive everything we build at EnejiStats.',
    mission_cards:[
      {icon:'fa-crosshairs',title:'Precision',desc:'Every stat is verified by trained Data Collection Officers and reviewed by supervisors before publication.'},
      {icon:'fa-shield-halved',title:'Integrity',desc:'We do not manipulate data. Verified badges only appear when data has passed our multi-stage review process.'},
      {icon:'fa-rotate',title:'Reliability',desc:'Live leaderboards, real-time updates, and 99%+ platform uptime so you can trust the data when it matters most.'},
    ],
     story_heading:'Our Story',
     story_paragraphs:[
      'EnejiStats was born out of a simple but powerful frustration: African football is full of exceptional talent that the world never gets to see — not because the players are not good enough, but because there is no reliable, verified data to prove it.',
      'Founded in Lagos, Nigeria, we set out to build Nigeria\'s trusted football data platform. Our proprietary Data Collection Officer (DCO) network now spans multiple Nigerian states, with trained officers attending matches, collecting granular performance data, and submitting it for supervisor review.',
      'The result is a growing database of verified match statistics — goals, assists, tackles, passes, saves, and more — for players across the grassroots and professional levels. This data powers our live leaderboards, public player profiles, and scouting tools.',
      'We believe African talent deserves the same quality of data infrastructure that exists in European football. EnejiStats is how we build that future — one verified match report at a time.',
    ],
     what_we_do_heading:'What We Do',
     what_we_do_tabs:TABS,
     values_heading:'Our Values',
    values:[
      {icon:'fa-star',title:'Excellence',desc:'We hold every data point to the highest standard of accuracy and professionalism.'},
      {icon:'fa-users',title:'Community',desc:'We exist to serve the African football community — players, clubs, scouts, and fans.'},
      {icon:'fa-lightbulb',title:'Innovation',desc:'We continuously improve our platform to stay ahead of the needs of modern football.'},
      {icon:'fa-handshake',title:'Trust',desc:'Every verified badge represents a promise we have kept to players and clubs.'},
    ],
     team_heading:'The Team',
     team_intro:'Passionate about football, data, and African talent.',
     team:[
       {name:'Chukwuemeka Eneji',role:'Founder & CEO',bio:'Former football analyst with 10+ years in African football scouting and data management.',photo_url:''},
       {name:'Adaeze Okonkwo',role:'Head of Data Operations',bio:'Oversees the DCO network and ensures data integrity across all match reports.',photo_url:''},
       {name:'Biodun Adeyemi',role:'CTO',bio:'Full-stack engineer with expertise in real-time sports data systems and analytics platforms.',photo_url:''},
     ],
     stats_players_label:'Players Registered',
     stats_clubs_label:'Clubs Onboarded',
     stats_matches_label:'Matches Tracked',
     stats_data_scouts_label:'Active Data Scouts',
    cta_title:"Ready to Join Nigeria's Football Data Revolution?",
    cta_text:'Register free today and start tracking your football journey with verified data.',
     cta_button_text:'Get Started Free',
     cta_contact_text:'Contact Us'
  };

  function App(){
    const [activeTab,setActiveTab]=useState('players');
    const [stats,setStats]=useState(null);
    const [content,setContent]=useState(ABOUT_DEFAULTS);

    // Live: the counters and the page text follow the server without a page reload.
    const live=useLiveVersion(['players','clubs','matches','stat_submissions','page_content'],8000);
    useEffect(()=>{
       fetch('/api/public/stats').then(r=>r.ok?r.json():Promise.reject())
         .then(setStats).catch(()=>setStats(s=>s||{players:0,clubs:0,matches:0,data_scouts:0}));
      fetch('/api/public/about').then(r=>r.ok?r.json():Promise.reject())
        .then(d=>{
          const arr=(value,fallback)=>Array.isArray(value)?value:parseJsonValue(value,fallback);
          setContent(c=>({
            ...c,...d,
            mission_cards:arr(d.mission_cards,c.mission_cards),
            story_paragraphs:arr(d.story_paragraphs,c.story_paragraphs),
            what_we_do_tabs:arr(d.what_we_do_tabs,c.what_we_do_tabs),
            values:arr(d.values,c.values),
            team:arr(d.team,c.team)
          }));
        })
        .catch(()=>{});
    },[live]);

    const tabs=content.what_we_do_tabs||TABS;
     const tab=tabs.find(t=>t.id===activeTab)||tabs[0]||{id:'default',label:'More',icon:'fa-circle-info',heading:'More',points:[],cta:'/register'};

    return html`<div>
      <${Header}/>

      <section class="hero">
        <div class="container" style="position:relative;z-index:1">
           <h1>${content.hero_title}</h1>
           <p>${content.hero_subtitle}</p>
        </div>
      </section>

      <!-- MISSION -->
      <section class="section section-alt">
        <div class="container">
           <h2 class="section-title">${content.mission_heading}</h2>
           <p class="section-sub">${content.mission_intro}</p>
          <div class="grid-3">
             ${(content.mission_cards||[]).map((c,i)=>html`<div key=${i} class="mission-card">
              <i class=${'fas '+c.icon}/>
              <h3>${c.title}</h3>
              <p>${c.desc}</p>
            </div>`)}
          </div>
        </div>
      </section>

      <!-- STORY -->
      <section class="section">
        <div class="container">
           <h2 class="section-title">${content.story_heading}</h2>
          <div class="story-content">
             ${(content.story_paragraphs||[]).map((p,i)=>html`<p key=${i}>${p}</p>`)}
          </div>
        </div>
      </section>

      <!-- WHAT WE DO -->
      <section class="section section-alt">
        <div class="container">
           <h2 class="section-title">${content.what_we_do_heading}</h2>
          <div style="max-width:800px;margin:0 auto">
            <div class="tabs-list">
               ${tabs.map(t=>html`<button key=${t.id} class=${'tab-btn'+(activeTab===t.id?' active':'')} onClick=${()=>setActiveTab(t.id)}>
                <i class=${'fas '+t.icon}/> ${t.label}
              </button>`)}
            </div>
            <div class="tab-panel">
              <h3><i class=${'fas '+tab.icon}/> ${tab.heading}</h3>
              <ul>${tab.points.map((p,i)=>html`<li key=${i}>${p}</li>`)}</ul>
              <a href=${tab.cta} class="btn-cta">Get Started →</a>
            </div>
          </div>
        </div>
      </section>

      <!-- VALUES -->
      <section class="section">
        <div class="container">
          <h2 class="section-title">${content.values_heading}</h2>
          <div class="grid-4">
             ${(content.values||[]).map((v,i)=>html`<div key=${i} class="value-card">
              <i class=${'fas '+v.icon}/>
              <h3>${v.title}</h3>
              <p>${v.desc}</p>
            </div>`)}
          </div>
        </div>
      </section>

      <!-- STATS BAND -->
      <section class="stats-band">
        <div class="container stats-grid">
           <${AnimatedCounter} target=${statNumber(stats?.players)} label=${content.stats_players_label}/>
           <${AnimatedCounter} target=${statNumber(stats?.clubs)} label=${content.stats_clubs_label}/>
           <${AnimatedCounter} target=${statNumber(stats?.matches)} label=${content.stats_matches_label}/>
           <${AnimatedCounter} target=${statNumber(stats?.data_scouts)} label=${content.stats_data_scouts_label}/>
        </div>
      </section>

      <!-- TEAM -->
      <section class="section section-alt">
        <div class="container">
           <h2 class="section-title">${content.team_heading}</h2>
           <p class="section-sub">${content.team_intro}</p>
          <div class="team-grid">
             ${(content.team||[]).map((m,i)=>html`<${TeamMember} key=${m.id||i} member=${m}/>`)}
          </div>
        </div>
      </section>

      <!-- CTA -->
      <section class="contact-cta">
        <div class="container">
           <h2>${content.cta_title}</h2>
           <p>${content.cta_text}</p>
           <a href="/register" class="btn-gold"><i class="fas fa-user-plus"/> ${content.cta_button_text}</a>
          <span style="display:inline-block;width:1rem"/>
           <a href="/contact" class="btn-gold" style="background:transparent;border:2px solid var(--gold);color:var(--gold)">${content.cta_contact_text}</a>
        </div>
      </section>

      <${Footer}/>
    </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
})();
