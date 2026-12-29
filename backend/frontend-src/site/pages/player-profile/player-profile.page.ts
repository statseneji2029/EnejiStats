// @ts-nocheck
/**
 * EnejiStats — Player profile page.
 *
 * Moved from the inline script of templates/player-profile.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './player-profile.css';
import Heatmap from '../../components/Heatmap';
import CareerHistory from '../../components/CareerHistory';
import { matchPositionText, profilePositions } from '../../lib/positions';
import { useLiveVersion } from '../../lib/live';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useRef}=preactHooks;
  const html=htm.bind(h);
  const year=new Date().getFullYear();
   const value=(obj,keys,fallback=0)=>{
     for(const key of keys){if(obj&&obj[key]!==undefined&&obj[key]!==null&&obj[key]!=='')return obj[key]}
     return fallback;
   };
   const idOf=p=>p&&(p.player_id||p.user_id||p.id||p._id);
   const nameOf=p=>[p&& (p.first_name||p.firstName),p&&(p.middle_name||p.middleName),p&&(p.last_name||p.lastName)].filter(Boolean).join(' ')||(p&&p.name)||'Player';
    /*
     * API responses are not always shaped identically.  Unwrap only known
     * response envelopes so the page never mistakes an envelope for a player.
     */
    const unwrap=x=>{
      let current=x;
      for(let i=0;i<4&&current&&typeof current==='object';i++){
        const next=current.player||current.profile||current.data||current.result;
        if(!next||next===current)break;
        current=next;
      }
      return current;
    };
    const normalizeProfile=x=>{
      const profile=unwrap(x);
      return profile&&typeof profile==='object'&&!Array.isArray(profile)?profile:null;
    };
    const normalizeStats=x=>{
      const stats=unwrap(x)||{};
      return {
        season:stats.season_stats||stats.seasonStats||stats.season||stats.stats||{},
        summary:stats.summary_stats||stats.summaryStats||stats.summary||{},
        matches:stats.match_stats||stats.matchStats||stats.match_data||stats.matchData||stats.matches||[],
        history:stats.career_history||stats.careerHistory||null
      };
    };
   const normalizePlayerFields=p=>{
      const x=normalizeProfile(p)||{};
      /* The server applies the player's Privacy Settings: a hidden date of birth arrives empty with dob_visible=false. */
      const dob=x.dob_visible===false?'':(x.dob||x.date_of_birth||x.dateOfBirth||'');
      let age=x.dob_visible===false?null:x.age;
      if(age==null && dob){
        const d=new Date(dob);
        if(!Number.isNaN(d.getTime())){
          age=Math.max(0,Math.floor((Date.now()-d.getTime())/(365.25*24*60*60*1000)));
        }
      }
      return {
        ...x,
        player_id:x.player_id||x.user_id||x.id||x._id||'',
        user_id:x.user_id||x.player_id||x.id||x._id||'',
        preferred_position:x.preferred_position||x.preferredPosition||x.position||'',
        current_club:x.current_club||x.club||x.club_name||x.clubName||'Free Agent',
        playing_category:x.playing_category||x.playingCategory||x.player_category||x.playerCategory||x.category||'',
        player_level:x.player_level||x.playerLevel||x.playing_level||x.playingLevel||x.level||'',
        preferred_foot:x.preferred_foot||x.preferredFoot||'',
        jersey_number:x.jersey_number||x.jerseyNumber||'',
        secondary_positions:x.secondary_positions||x.secondaryPositions||[],
        age
      };
    };
    const roleOf=pos=>{
     const p=String(pos||'').toUpperCase().replace(/[_-]+/g,' ');
     if(p.includes('KEEPER')||['GK','G','GOALIE'].includes(p))return 'Goalkeeper';
     if(p.includes('FORWARD')||p.includes('WINGER')||['ST','CF','SS','LW','RW','CAM','F','FW'].includes(p))return 'Attacker';
     if(p.includes('MIDFIELD')||['CM','CDM','LM','RM','AM','MID'].includes(p))return 'Midfielder';
     if(p.includes('DEFEN')||p.includes('BACK')||['CB','LB','RB','LWB','RWB','D'].includes(p))return 'Defender';
     return 'Outfield';
   };
   const pct=(a,b)=>b?(Number(a)/Number(b)*100).toFixed(1)+'%':'—';
   function metricsFor(role,s,summary){
     const minutes=value(s,['minutes_played_total','minutes_played'],0);
     const matches=value(summary,['matchesPlayed','matches_played','matches'],value(s,['matches','matches_played'],0));
     const base=[['fa-calendar-check','Matches Played',matches],['fa-clock','Minutes Played',minutes+"'"]];
     if(role==='Goalkeeper')return base.concat([['fa-hands','Saves',value(s,['saves','shots_saved'],0)],['fa-list-check','Clean Sheets',value(s,['clean_sheets','cleanSheets'],0)],['fa-shield-halved','Goals Conceded',value(s,['goals_conceded','conceded'],0)],['fa-hand-paper','Penalty Saves',value(s,['penalty_saves','penalties_saved'],0)]]);
     if(role==='Defender')return base.concat([['fa-shield','Tackles Won',value(s,['tackles_won','successful_tackles'],0)],['fa-shield','Tackles Lost',value(s,['tackles_lost','unsuccessful_tackles'],0)],['fa-ban','Interceptions',value(s,['interceptions'],0)],['fa-arrow-up','Clearances',value(s,['clearances'],0)],['fa-square','Yellow Cards',value(s,['yellow_cards'],0)]]);
     if(role==='Midfielder')return base.concat([['fa-handshake','Assists',value(s,['assists','assists_total'],0)],['fa-right-left','Short Passes',value(s,['successful_short_passes','completed_short_passes'],0)+'/'+value(s,['unsuccessful_short_passes','incomplete_short_passes'],0)],['fa-arrows-up-down','Long Passes',value(s,['successful_long_passes','completed_long_passes'],0)+'/'+value(s,['unsuccessful_long_passes','incomplete_long_passes'],0)],['fa-crosshairs','Crosses',value(s,['successful_crosses','completed_crosses'],0)]]);
     return base.concat([['fa-futbol','Goals',value(s,['goals','goals_scored'],0)],['fa-handshake','Assists',value(s,['assists','assists_total'],0)],['fa-bullseye','Shots On Target',value(s,['shots_on_target','on_target_shots'],0)],['fa-bullseye','Shots Off Target',value(s,['shots_off_target','off_target_shots'],0)]]);
   }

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
            <a href="#" class="active">Stats Area <i class="fas fa-chevron-down" style="font-size:0.65rem"/></a>
            <div class="dropdown-menu"><a href="/browse">Browse</a></div>
          </div>
          <a href="/leaderboard">Leaderboard</a>
          <a href="/competitions">Competitions & Trials</a>
          <a href="/pricing">Pricing</a><a href="/contact">Contact</a>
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
        <a href="/pricing" onClick=${()=>setOpen(false)}>Pricing</a>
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
          <p style="margin-top:0.75rem">Nigeria's trusted football data platform.</p>
        </div>
        <div class="footer-col">
          <h4>Quick Links</h4>
          <ul>
            <li><a href="/">Home</a></li><li><a href="/browse">Browse Players</a></li>
            <li><a href="/leaderboard">Leaderboard</a></li><li><a href="/pricing">Pricing</a></li>
            <li><a href="/contact">Contact</a></li><li><a href="/register">Register</a></li>
          </ul>
        </div>
        <div class="footer-col"><h4>For Users</h4><ul>
          <li><a href="/browse?type=clubs">Club Stats</a></li>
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
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a></span>
      </div>
    </footer>`;
  }

  function App(){
    const [player,setPlayer]=useState(null);
     const [apiStats,setApiStats]=useState({season:{},summary:{},matches:[],history:null});
    const [loading,setLoading]=useState(true);
     const [error,setError]=useState(false);
     const [isLoggedIn,setIsLoggedIn]=useState(false);
    const [activeTab,setActiveTab]=useState('season');
    const [matchPage,setMatchPage]=useState(1);
    const [matches,setMatches]=useState([]);
    const [matchLoading,setMatchLoading]=useState(false);
     const [matchPages,setMatchPages]=useState(1);
    const MATCH_LIMIT=6;

    // Live: the profile, its statistics and its matches follow the server without a page reload.
    const live=useLiveVersion(['players','player_stats','stat_submissions','stat_submission_players','player_media'],6000);
    const liveSeen=useRef(live);
    const matchPageRef=useRef(1);
    matchPageRef.current=matchPage;
    useEffect(()=>{
      const background=liveSeen.current!==live;      // a live update reloads behind what is on screen
      liveSeen.current=live;
      const params=new URLSearchParams(window.location.search);
       const pathParts=window.location.pathname.split('/').filter(Boolean);
       let id=params.get('id')||
         (pathParts[0]==='players'&&pathParts[1]?decodeURIComponent(pathParts[1]):null);
       const load=async()=>{
        if(!background)setLoading(true);
        try{
           if(!id){
             try{
               const meRes=await fetch('/api/auth/me',{credentials:'include',cache:'no-store',headers:{Accept:'application/json'}});
                if(meRes.ok){const me=await meRes.json();const user=me?.user||me?.data||me;if(user&&idOf(user)){setIsLoggedIn(true);id=idOf(user);}}
             }catch(e){}
           }
            // A profile page without a player id must not render demo data.
             // This prevents an invalid browse link from showing demo data.
            if(!id){if(!background)setError(true);return;}
            const publicRes=await fetch(
              '/api/public/players/'+encodeURIComponent(id),
              {credentials:'include',cache:'no-store',headers:{Accept:'application/json'}}
            );
            if(!publicRes.ok)throw new Error('Public player profile request failed');
            const profileJson=await publicRes.json();
            const profile=normalizePlayerFields(profileJson);
            if(!profile)throw new Error('Invalid player profile response');
            setPlayer(profile);
            setApiStats(normalizeStats(profileJson));

            // Prefer the same tracker-backed aggregation used by the Player
            // Dashboard/Stats tab when the viewer is authenticated.
            try{
              const authRes=await fetch('/api/auth/me',{credentials:'include',cache:'no-store',headers:{Accept:'application/json'}});
              if(authRes.ok){
                setIsLoggedIn(true);
                const summaryRes=await fetch(
                  '/api/player/'+encodeURIComponent(id)+'/stats/summary',
                  {credentials:'include',cache:'no-store',headers:{Accept:'application/json'}}
                );
                if(summaryRes.ok){
                  const live=normalizeStats(await summaryRes.json());
                  setApiStats(prev=>({
                    season:Object.keys(live.season).length?live.season:prev.season,
                    summary:Object.keys(live.summary).length?live.summary:prev.summary,
                    matches:Array.isArray(live.matches)&&live.matches.length?live.matches:prev.matches,
                    history:live.history||prev.history
                  }));
                }
              }
            }catch(_){}
            fetchMatches(id,background?matchPageRef.current:1,background);
         }catch(e){
           /*
            * Never substitute demo content for a failed live request.  A
            * failed request must produce the normal not-found state instead.
            */
           if(!background)setError(true);
         }finally{setLoading(false);}
      };
      load();
    },[live]);

     // The title, description, canonical address, sharing tags and structured data of a profile are
     // written by the server (app/seo_routes.py) and must stay exactly as served: search engines read
     // the page after this script has run, so nothing here may rewrite them.


    const fetchMatches=async(id,p,quiet)=>{
      if(!quiet)setMatchLoading(true);
      try{
         const res=await fetch('/api/public/players/'+encodeURIComponent(id)+'/matches?page='+p+'&limit='+MATCH_LIMIT,{credentials:'include',cache:'no-store',headers:{Accept:'application/json'}});
         if(!res.ok)throw new Error();
         const json=await res.json();
          const matchPayload=json&&typeof json==='object'?json:{};
          const nested=matchPayload.data&&typeof matchPayload.data==='object'
            ?matchPayload.data:null;
          const matchList=Array.isArray(json)?json:
            (Array.isArray(matchPayload.data)?matchPayload.data:
              (Array.isArray(matchPayload.matches)?matchPayload.matches:
                (nested&&Array.isArray(nested.matches)?nested.matches:[])));
         setMatches(matchList);
           setMatchPages(matchPayload.pages||matchPayload.total_pages||matchPayload.totalPages||
             (nested&& (nested.pages||nested.total_pages||nested.totalPages))||1);
        setMatchPage(p);
       }catch(e){if(p===1&&!quiet)setMatches([]);}
      finally{setMatchLoading(false);}
    };

    const fmtDate=d=>{try{return new Date(d).toLocaleDateString('en-NG',{day:'numeric',month:'short',year:'numeric'});}catch(e){return d;}};

    if(loading)return html`<div>
      <${Header}/>
      <div class="profile-hero"><div class="container hero-grid">
        <div class="skeleton" style="width:110px;height:110px;border-radius:50%"/>
        <div>
          <div class="skeleton" style="width:200px;height:28px;margin-bottom:0.75rem"/>
          <div class="skeleton" style="width:300px;height:16px;margin-bottom:0.5rem"/>
          <div class="skeleton" style="width:250px;height:16px"/>
        </div>
      </div></div>
      <${Footer}/>
    </div>`;

    if(error)return html`<div>
      <${Header}/>
      <div class="not-found container">
        <i class="fas fa-user-slash"/>
        <h2>Player not found</h2>
        <p style="color:var(--muted);margin:0.75rem 0 1.5rem">This player profile does not exist or has been removed.</p>
        <a href="/browse" class="btn-sm-gold">Browse Players</a>
      </div>
      <${Footer}/>
    </div>`;

     const p=player;
     const statSeason=apiStats.season||{};
     const statSummary=apiStats.summary||{};
     const displayName=nameOf(p);
      const photoUrl=p.photo_url||p.photo||'';
     // Registered positions: one primary outside the bracket, the secondary ones inside — "LB (CM, RM)".
     const registered=profilePositions(p);
     const position=registered.primary||'Outfield';
     const positionDisplay=registered.display||'Position not set';
     const role=roleOf(position);
     const season=Object.keys(statSeason).length?{...(p.season||{}),...statSeason}:(p.season||p.career||{});
     const roleMetrics=metricsFor(role,season,statSummary);
     const careerMetrics=metricsFor(role,p.career||{},p.career||{});
      const dobVisible=p.dob_visible===true && (p.dob||p.date_of_birth||p.dateOfBirth);
      const profileRows=[
       ['Player ID',idOf(p)||'—'],
       ['Position',positionDisplay],
       ['Position Category',registered.category||'—'],
       ['Height',p.height?String(p.height).replace(/cm$/i,'')+'cm':'—'],
       ['Weight',p.weight?String(p.weight).replace(/kg$/i,'')+'kg':'—'],
       ['Preferred Foot',p.preferred_foot||p.preferredFoot||'—'],
       ['Jersey No.',p.jersey_number||p.jerseyNumber||'—'],
       ['State',p.state||p.home_state||'—'],
       ['Club',p.current_club||p.club||'—'],
       ['Nationality',p.nationality||p.country||'—'],
       ['Playing Category',p.playing_category||p.player_category||p.category||'—'],
       ['Playing Level',p.player_level||p.playing_level||p.level||'—'],
       ['Date of Birth',dobVisible?(p.dob||p.date_of_birth||p.dateOfBirth):'—'],
       ['Age Range',!dobVisible&&p.age_range?p.age_range:'—']
     ].filter(([,v])=>v&&v!=='—');
      const bio=p.bio||p.biography||'';
      const achievements=Array.isArray(p.achievements)?p.achievements:Array.isArray(p.awards)?p.awards:Array.isArray(p.badges)?p.badges:[];

    return html`<div>
      <${Header}/>
       <div class="breadcrumb"><a href="/">Home</a> <span>›</span> <a href="/browse">Browse Players</a> <span>›</span> ${nameOf(p)}</div>

      <!-- HERO BANNER -->
      <div class="profile-hero">
        <div class="container hero-grid">
          <div class="player-photo">
             ${photoUrl
                ?html`<img src=${photoUrl} alt=${displayName} onError=${e=>e.currentTarget.src='https://enejistats.onrender.com/default-player.jpg'}/>`
               :html`<img src="https://enejistats.onrender.com/default-player.jpg" alt=${displayName}/>`}
          </div>
          <div class="player-info">
            <h1>
               ${displayName}
               ${(p.verified||p.is_verified)&&html`<span class="verified-badge"><i class="fas fa-circle-check"/> Verified</span>`}
            </h1>
            <div class="hero-meta-row">
               <span title="Primary position, then secondary positions in brackets"><i class="fas fa-user-tag"/> ${positionDisplay}</span>
               <span><i class="fas fa-shield-halved"/> ${p.current_club||p.club||'Free Agent'}</span>
               ${(p.nationality||p.country)&&html`<span><i class="fas fa-flag"/> ${p.nationality||p.country}</span>`}
              ${p.age!=null?html`<span><i class="fas fa-birthday-cake"/> ${p.age} yrs</span>`:(p.age_range&&html`<span><i class="fas fa-birthday-cake"/> Age ${p.age_range}</span>`)}
            </div>
            <div class="hero-stats">
              <div class="hs"><div class="hs-val">${season.goals??p.career?.goals??0}</div><div class="hs-label">Goals</div></div>
              <div class="hs"><div class="hs-val">${season.assists??p.career?.assists??0}</div><div class="hs-label">Assists</div></div>
              <div class="hs"><div class="hs-val">${season.matches??p.career?.matches??0}</div><div class="hs-label">Matches</div></div>
            </div>
            <div class="hero-actions">
                <a href=${'/player-dashboard?player='+encodeURIComponent(idOf(p)||p.id||'')} class="btn-sm-gold"><i class="fas fa-chart-line"/> Full Dashboard</a>
              <a href="/browse" class="btn-sm-outline"><i class="fas fa-arrow-left"/> Back to Browse</a>
                 <button class="btn-sm-gold" style="cursor:pointer;border:none;padding:0.45rem 1rem;border-radius:6px;font-weight:700;font-size:0.82rem;display:inline-flex;align-items:center;gap:0.4rem" onClick=${()=>window.openShareModal({type:"player",name:displayName,sub:position+" · "+(p.current_club||p.club||"Free Agent"),photo:photoUrl||null,verified:!!(p.verified||p.is_verified),initials:displayName[0].toUpperCase(),stats:[{val:season.goals??p.career?.goals??0,label:"Goals"},{val:season.assists??p.career?.assists??0,label:"Assists"},{val:season.matches??p.career?.matches??0,label:"Matches"}]})}><i class="fas fa-share-nodes"/> Share Profile</button>
            </div>
          </div>
        </div>
      </div>

      <div class="content-wrap">
        <div class="container content-grid">
          <!-- SIDEBAR -->
          <div>
            <!-- BIO -->
            <div class="info-card">
              <div class="card-head"><i class="fas fa-address-card"/> Profile Information</div>
              <div class="info-rows">
                 ${profileRows.map(([l,v])=>html`<div class="info-row">
                  <span class="info-row-label">${l}</span>
                  <span class="info-row-val">${v}</span>
                </div>`)}
              </div>
            </div>
              ${bio&&html`<div class="info-card">
               <div class="card-head"><i class="fas fa-user-tag"/> Player Bio</div>
               <p class="bio-copy">${bio}</p>
              </div>`}

            <!-- BADGES -->
             ${achievements.length>0&&html`<div class="info-card">
              <div class="card-head"><i class="fas fa-medal"/> Achievements</div>
              <div style="padding:1rem;display:flex;flex-direction:column;gap:0.5rem">
                 ${achievements.map((b,i)=>html`<div key=${i} style="display:flex;align-items:center;gap:0.65rem;font-size:0.88rem">
                   <i class=${'fas '+(b.icon||'fa-star')} style="color:var(--gold)"/> ${b.label||b}
                </div>`)}
              </div>
            </div>`}
          </div>

          <!-- MAIN CONTENT -->
          <div>
            <!-- TABS -->
            <div class="tabs-bar">
              ${[['season','This Season','fa-calendar'],['career','Career','fa-chart-line'],['matches','Match History','fa-futbol'],['heatmap','Heatmap','fa-fire'],['history','Clubs & Positions','fa-clock-rotate-left']].map(([id,label,icon])=>html`
                <button key=${id} class=${'tab-btn'+(activeTab===id?' active':'')} onClick=${()=>setActiveTab(id)}>
                  <i class=${'fas '+icon}/> ${label}
                </button>`)}
            </div>

            ${activeTab==='season'&&html`<div>
                <h2 class="section-title">${role} Season Metrics</h2>
               <div class="stat-grid">
                 ${roleMetrics.map(([icon,label,val])=>html`<div class="stat-card">
                   <i class=${'fas '+icon} style="color:var(--gold)"></i>
                   <div class="stat-val" style="font-size:1.45rem">${val}</div>
                   <div class="stat-label">${label}</div>
                 </div>`)}
               </div>
               <p class="role-note">Showing role-specific ${role.toLowerCase()} metrics from the live player statistics service.</p>
              ${(season.yellow_cards!==undefined||season.red_cards!==undefined)&&html`<div class="info-card">
                <div class="card-head"><i class="fas fa-rectangle-xmark"/> Disciplinary</div>
                <div class="info-rows">
                  <div class="info-row"><span class="info-row-label">Yellow Cards</span><span class="info-row-val" style="color:#f59e0b">${season.yellow_cards||0} <i class="fas fa-square"/></span></div>
                  <div class="info-row"><span class="info-row-label">Red Cards</span><span class="info-row-val" style="color:#ef4444">${season.red_cards||0} <i class="fas fa-square"/></span></div>
                </div>
              </div>`}
            </div>`}

             ${activeTab==='career'&&html`<div>
               <h2 class="section-title">${role} Career Metrics</h2>
               <div class="stat-grid">
                 ${careerMetrics.map(([icon,label,val])=>html`<div class="stat-card">
                   <i class=${'fas '+icon} style="color:var(--gold)"></i>
                   <div class="stat-val" style="font-size:1.45rem">${val}</div>
                   <div class="stat-label">${label}</div>
                 </div>`)}
               </div>
            </div>`}

            ${activeTab==='heatmap'&&html`<${Heatmap} matches=${Array.isArray(apiStats.matches)?apiStats.matches:[]} title="Heatmap & Actions" playerName=${displayName} showMatch=${true}/>`}

            ${activeTab==='history'&&html`<${CareerHistory} history=${apiStats.history} playerName=${displayName}/>`}

            ${activeTab==='matches'&&html`<div>
              <div class="match-table-wrap">
                <table class="match-table">
                   <thead><tr><th>Date</th><th>Opponent</th><th>Competition</th><th>Position</th><th>Result</th><th>Goals</th><th>Ast</th><th>Mins</th></tr></thead>
                  <tbody>
                     ${matchLoading?Array(5).fill(0).map((_,i)=>html`<tr key=${i}><td colspan="8"><div class="skeleton" style="height:24px;margin:4px 0"/></td></tr>`):
                     matches.length===0?html`<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:2rem">No match history available.</td></tr>`:
                    matches.map(m=>{
                       const homeScore=m.home_score??m.score?.home;
                       const awayScore=m.away_score??m.score?.away;
                       const result=m.result||(
                         Number(homeScore)>Number(awayScore)?'W':
                         Number(homeScore)<Number(awayScore)?'L':
                         (homeScore!==undefined&&awayScore!==undefined?'D':'?')
                       );
                       const opponent=m.opponent||m.opponent_club||
                         (m.home_team_name&&m.away_team_name
                           ?m.home_team_name+' vs '+m.away_team_name:'—');
                       const score=typeof m.score==='object'
                         ?(homeScore!==undefined&&awayScore!==undefined?homeScore+'-'+awayScore:'')
                         :(m.score||'');
                       const matchStats=m.stats||{};
                       const goals=m.goals??matchStats.goals??'—';
                       const assists=m.assists??matchStats.assists??'—';
                       const minutes=m.minutes??m.minutes_played;
                      return html`<tr key=${m.id}>
                        <td style="white-space:nowrap;color:var(--muted)">${fmtDate(m.date)}</td>
                         <td><strong>${opponent}</strong></td>
                        <td style="color:var(--muted);font-size:0.8rem">${m.competition||'—'}</td>
                        <td style="white-space:nowrap;font-weight:700" title="Position started in, then any position moved to during the match">${matchPositionText(m)||'—'}</td>
                        <td>
                           <span class=${'result-badge '+(result==='W'?'result-w':result==='L'?'result-l':'result-d')}>${result}</span>
                           <span style="color:var(--muted);margin-left:0.4rem;font-size:0.78rem">${score}</span>
                        </td>
                         <td>${goals}</td>
                         <td>${assists}</td>
                         <td style="color:var(--muted)">${minutes??'—'}${minutes!==undefined?"'":''}</td>
                      </tr>`;
                    })}
                  </tbody>
                </table>
              </div>
              ${matchPages>1&&html`<div class="pagination">
                 <button class="page-btn" disabled=${matchPage===1} onClick=${()=>fetchMatches(idOf(p),matchPage-1)}><i class="fas fa-chevron-left"/></button>
                 ${Array.from({length:matchPages},(_,i)=>html`<button key=${i+1} class=${'page-btn'+(matchPage===i+1?' active':'')} onClick=${()=>fetchMatches(idOf(p),i+1)}>${i+1}</button>`)}
                 <button class="page-btn" disabled=${matchPage===matchPages} onClick=${()=>fetchMatches(idOf(p),matchPage+1)}><i class="fas fa-chevron-right"/></button>
              </div>`}
              ${!isLoggedIn&&html`<div class="paywall-card">
                <h3><i class="fas fa-lock" style="color:var(--gold)"/> Full Match History Locked</h3>
                <p>Register or sign in to view the complete match history, detailed stats, and scout-grade reports.</p>
                <a href="/register" class="btn-sm-gold">Get Started Free</a>
              </div>`}
            </div>`}
          </div>
        </div>
      </div>
      <${Footer}/>
    </div>`;
  }

  /*
   * This document has one rendering owner: Preact.  Clear any server/static
   * profile markup that may have been appended beside or inside #app before
   * mounting, otherwise the old demo card can remain above the live tree and
   * a second unbranded profile can remain below the footer.
   */
  const appRoot=document.getElementById('app');
  if(appRoot){
    document.documentElement.classList.add('preact-mounted');
    appRoot.replaceChildren();
    Array.from(document.body.children).forEach(child=>{
      if(child!==appRoot&&child.tagName!=='SCRIPT')child.remove();
    });
    render(html`<${App}/>`,appRoot);
  }
})();

/* EnejiStats Share Card */
(function(){
  var _overlay=null;
  function closeShare(){if(_overlay){_overlay.remove();_overlay=null;}}

  function roundRect(c,x,y,w,h,r){
    c.beginPath();c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);
    c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    c.lineTo(x+r,y+h);c.quadraticCurveTo(x,y+h,x,y+h-r);
    c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath();
  }

   function drawCard(canvas,data,imgEl,logoEl){
    var dpr=Math.min(window.devicePixelRatio||1,2);
    var W=480,H=270;
    canvas.width=W*dpr;canvas.height=H*dpr;
    canvas.style.width=W+'px';canvas.style.height=H+'px';
    var c=canvas.getContext('2d');
    c.scale(dpr,dpr);

    /* Background */
    var bg=c.createLinearGradient(0,0,W,H);
    bg.addColorStop(0,'#0a1535');bg.addColorStop(1,'#162060');
    c.fillStyle=bg;c.fillRect(0,0,W,H);

    /* Subtle gold glow */
    var glow=c.createRadialGradient(W*0.8,H*0.8,10,W*0.8,H*0.8,200);
    glow.addColorStop(0,'rgba(245,184,0,0.09)');glow.addColorStop(1,'rgba(0,0,0,0)');
    c.fillStyle=glow;c.fillRect(0,0,W,H);

    /* Gold top stripe */
    c.fillStyle='#f5b800';c.fillRect(0,0,W,5);

    /* Photo circle */
    var cx=75,cy=125,r=54;
    c.save();
    c.beginPath();c.arc(cx,cy,r,0,Math.PI*2);
    c.fillStyle='#1e2d60';c.fill();
    c.strokeStyle='#f5b800';c.lineWidth=3;c.stroke();
    if(imgEl&&imgEl.naturalWidth>0){
      try{
        c.clip();
        var s=Math.min(imgEl.naturalWidth,imgEl.naturalHeight);
        var sx=(imgEl.naturalWidth-s)/2,sy=(imgEl.naturalHeight-s)/2;
        c.drawImage(imgEl,sx,sy,s,s,cx-r,cy-r,r*2,r*2);
      }catch(e){}
    } else {
      c.fillStyle='#f5b800';c.font='bold 34px Arial';
      c.textAlign='center';c.textBaseline='middle';
      c.fillText(data.initials||'?',cx,cy+2);
    }
    c.restore();

    /* Verified badge */
    if(data.verified){
      c.save();
      c.fillStyle='#f5b800';c.beginPath();c.arc(cx+r-4,cy-r+5,9,0,Math.PI*2);c.fill();
      c.fillStyle='#0d1b3e';c.font='bold 11px Arial';c.textAlign='center';c.textBaseline='middle';
      c.fillText('✓',cx+r-4,cy-r+5);
      c.restore();
    }

     /* Dynamic EnejiStats branding, loaded from the shared static asset */
     if(logoEl&&logoEl.naturalWidth>0){
       var logoW=82,logoH=24;
       var logoRatio=logoEl.naturalWidth/logoEl.naturalHeight;
       if(logoRatio>logoW/logoH)logoH=logoW/logoRatio;
       else logoW=logoH*logoRatio;
       c.drawImage(logoEl,W-logoW-10,8,logoW,logoH);
     }

    /* Name */
    var rx=146;
    c.fillStyle='#ffffff';
    var fsize=22;
    c.font='bold '+fsize+'px Arial';
    while(c.measureText(data.name||'').width>W-rx-16&&fsize>14){
      fsize--;c.font='bold '+fsize+'px Arial';
    }
    c.textAlign='left';c.textBaseline='alphabetic';
    c.fillText(data.name||'',rx,55);

    /* Subtitle */
    c.font='12px Arial';c.fillStyle='rgba(255,255,255,0.7)';
    var sub=data.sub||'';
    if(c.measureText(sub).width>W-rx-16)sub=sub.slice(0,Math.floor(sub.length*(W-rx-16)/c.measureText(sub).width)-3)+'...';
    c.fillText(sub,rx,76);

    /* Stats boxes */
    var stats=data.stats||[];
    var bw=62,bh=46,gap=8,sy2=100;
    stats.forEach(function(st,i){
      var bxs=rx+i*(bw+gap);
      c.fillStyle='rgba(245,184,0,0.13)';
      roundRect(c,bxs,sy2,bw,bh,7);c.fill();
      c.strokeStyle='rgba(245,184,0,0.3)';c.lineWidth=1;
      roundRect(c,bxs,sy2,bw,bh,7);c.stroke();
      c.fillStyle='#f5b800';c.font='bold 19px Arial';
      c.textAlign='center';c.textBaseline='alphabetic';
      c.fillText(String(st.val),bxs+bw/2,sy2+28);
      c.fillStyle='rgba(255,255,255,0.6)';c.font='9px Arial';
      c.fillText(st.label,bxs+bw/2,sy2+41);
    });

    /* Bottom URL bar */
    c.fillStyle='rgba(0,0,0,0.42)';c.fillRect(0,H-32,W,32);
    c.font='11px Arial';c.fillStyle='rgba(245,184,0,0.85)';
    c.textAlign='left';c.textBaseline='middle';
    c.fillText('enejistats.com',12,H-16);
    c.fillStyle='rgba(255,255,255,0.55)';c.textAlign='right';
    var url=window.location.href;if(url.length>58)url=url.slice(0,55)+'...';
    c.fillText(url,W-12,H-16);
  }

  window.openShareModal=function(data){
    closeShare();
    var label=data.type==='club'?'Club':'Player';
    var hasNative=!!navigator.share;
    _overlay=document.createElement('div');
    _overlay.className='share-modal-overlay';
    _overlay.innerHTML='<div class="share-modal">'
      +'<div class="share-modal-head">'
        +'<span class="share-modal-title"><i class="fas fa-share-nodes"></i>&nbsp;Share '+label+' Profile</span>'
        +'<button class="share-modal-close" id="shareClose">&times;</button>'
      +'</div>'
      +'<canvas id="shareCanvas"></canvas>'
      +'<div class="share-btns">'
        +'<button class="share-btn share-btn-gold" id="shareDlBtn"><i class="fas fa-download"></i>&nbsp;Download Card</button>'
        +(hasNative?'<button class="share-btn share-btn-native" id="shareNativeBtn"><i class="fas fa-share"></i>&nbsp;Share</button>':'')
        +'<button class="share-btn share-btn-outline" id="shareCopyBtn"><i class="fas fa-link"></i>&nbsp;Copy Link</button>'
      +'</div>'
      +'<div class="share-link-row">'
        +'<input class="share-link-input" id="shareLinkIn" readonly/>'
      +'</div>'
      +'<div class="share-copied" id="shareCopiedMsg"></div>'
    +'</div>';
    _overlay.addEventListener('click',function(e){if(e.target===_overlay)closeShare();});
    document.body.appendChild(_overlay);

    var canvas=document.getElementById('shareCanvas');
    var linkIn=document.getElementById('shareLinkIn');
    var copiedMsg=document.getElementById('shareCopiedMsg');
    linkIn.value=window.location.href;

    document.getElementById('shareClose').onclick=closeShare;

     /* Draw card using the same dynamic branding asset as the index page */
     var logo=new Image();
     var drawWithAssets=function(photo){
       if(logo.complete&&logo.naturalWidth>0)drawCard(canvas,data,photo,logo);
       else{
         logo.onload=function(){drawCard(canvas,data,photo,logo);};
         logo.onerror=function(){drawCard(canvas,data,photo,null);};
       }
     };
     logo.src='/static/images/eneji-stats-branding.png';
    if(data.photo){
      var img=new Image();img.crossOrigin='anonymous';
       img.onload=function(){drawWithAssets(img);};
       img.onerror=function(){drawWithAssets(null);};
      img.src=data.photo;
     } else {drawWithAssets(null);}

    /* Download */
    document.getElementById('shareDlBtn').onclick=function(){
      var a=document.createElement('a');
      a.download='enejistats-'+data.type+'-profile.png';
      a.href=canvas.toDataURL('image/png');a.click();
    };

    /* Native share */
    if(hasNative){
      document.getElementById('shareNativeBtn').onclick=function(){
        canvas.toBlob(function(blob){
          var file=new File([blob],'enejistats-profile.png',{type:'image/png'});
          navigator.share({title:'EnejiStats Profile',url:window.location.href,files:[file]})
            .catch(function(){navigator.share({title:'EnejiStats Profile',url:window.location.href}).catch(function(){});});
        });
      };
    }

    /* Copy link */
    document.getElementById('shareCopyBtn').onclick=function(){
      if(navigator.clipboard){
        navigator.clipboard.writeText(window.location.href).then(function(){
          copiedMsg.textContent='✓ Link copied to clipboard!';
          setTimeout(function(){copiedMsg.textContent='';},2500);
        });
      } else {
        linkIn.select();document.execCommand('copy');
        copiedMsg.textContent='✓ Copied!';
        setTimeout(function(){copiedMsg.textContent='';},2500);
      }
    };
  };
})();
