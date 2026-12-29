// @ts-nocheck
/**
 * EnejiStats — Browse players and clubs page.
 *
 * Moved from the inline script of templates/browse.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './browse.css';
import { useLiveVersion } from '../../lib/live';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useCallback,useRef,useMemo}=preactHooks;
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
          <button class="hamburger" onClick=${()=>setOpen(true)}><span/><span/><span/></button>
        </div>
        <div class=${'mobile-nav'+(open?' open':'')}>
          <div class="mobile-nav-top">
            <${Logo}/><button class="close-btn" onClick=${()=>setOpen(false)}><i class="fas fa-times"/></button>
          </div>
          <a href="/" onClick=${()=>setOpen(false)}>Home</a>
          <a href="/about" onClick=${()=>setOpen(false)}>About</a>
          <a href="/livescore" onClick=${()=>setOpen(false)}>Livescore</a>
          <a href="/browse" class="active" onClick=${()=>setOpen(false)}>Browse</a>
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
        <span>© ${year} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`;
  }

  /* PLAYER CARD */
  const countryCodes={
    nigeria:'ng',ghana:'gh',senegal:'sn',cameroon:'cm',kenya:'ke',egypt:'eg',
    morocco:'ma',algeria:'dz',tunisia:'tn','south africa':'za',zambia:'zm',
    zimbabwe:'zw',uganda:'ug',tanzania:'tz',rwanda:'rw',mali:'ml',benin:'bj',
    togo:'tg','ivory coast':'ci',"côte d'ivoire":'ci','burkina faso':'bf',
    guinea:'gn','sierra leone':'sl',liberia:'lr',gambia:'gm',ethiopia:'et',
    sudan:'sd',angola:'ao',mozambique:'mz',congo:'cg',"democratic republic of the congo":'cd',
    brazil:'br',england:'gb',france:'fr',germany:'de',spain:'es',portugal:'pt'
  };

  function getCountryCode(player){
    const explicit=player.countryCode||player.country_code;
    if(explicit)return String(explicit).toLowerCase();
    const country=(player.nationality||player.country||'').toLowerCase().trim();
    return countryCodes[country]||'';
  }

  function metric(value){
    return value===undefined||value===null||value===''?0:value;
  }

  function getStatPreview(player){
    const stats=player.stats||player.statistics||{};
    const position=(player.position||'').toLowerCase();
    const stat=(...keys)=>{
      for(const key of keys)if(stats[key]!==undefined)return stats[key];
      return 0;
    };
    let metrics;
    if(position.includes('forward')||position.includes('attacker')||position.includes('striker')){
      metrics=[
        ['Goals',stat('goals')],
        ['Assists',stat('assists')],
        ['On target',stat('shots_on_target','shotsOnTarget')],
        ['Off target',stat('shots_off_target','shotsOffTarget')]
      ];
    }else if(position.includes('midfield')){
      metrics=[
        ['Assists',stat('assists')],
        ['Short pass',`${metric(stat('successful_short_passes','successfulShortPasses'))}/${metric(stat('unsuccessful_short_passes','unsuccessfulShortPasses'))}`],
        ['Long pass',`${metric(stat('successful_long_passes','successfulLongPasses'))}/${metric(stat('unsuccessful_long_passes','unsuccessfulLongPasses'))}`],
        ['Crosses',stat('successful_crosses','successfulCrosses')]
      ];
    }else if(position.includes('defend')){
      metrics=[
        ['Tackles',`${metric(stat('tackles_won','tacklesWon'))}/${metric(stat('tackles_lost','tacklesLost'))}`],
        ['Interceptions',stat('interceptions')],
        ['Clearances',stat('clearances')],
        ['Yellow cards',stat('yellow_cards','yellowCards')]
      ];
    }else if(position.includes('keeper')||position.includes('goal')){
      metrics=[
        ['Saves',stat('saves')],
        ['Clean sheets',stat('clean_sheets','cleanSheets')],
        ['Conceded',stat('goals_conceded','goalsConceded')],
        ['Penalty saves',stat('penalty_saves','penaltySaves')]
      ];
    }else{
      metrics=[['Matches',stat('matches')]];
    }
    return html`${metrics.map(([label,value])=>html`<span class="player-stat"><strong>${label}:</strong> ${value}</span>`)}`;
  }

  function PlayerCard({player}){
    const name=player.name||player.fullName||'Unknown Player';
     // Public player records may expose their canonical identifier as
     // player_id or user_id. Preserve it in the profile link so the profile
     // page never falls through to the demo player.
     const playerId=player.player_id||player.user_id||player.id||player._id;
     const photo=player.photo_url||player.photo||'';
    const club=player.club||player.current_club||player.currentClub||'Free Agent';
    const nationality=player.nationality||player.country||'—';
    const code=getCountryCode(player);
    const initials=name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
    return html`<a href=${'/players/'+encodeURIComponent(playerId)} class="card player-card">
      <div class="card-body">
        <div class="card-top">
           <div class="card-avatar player-photo">
            ${photo
              ?html`<img src=${photo} alt=${name} onError=${e=>{e.target.style.display='none';}}/>`
              :initials}
          </div>
        </div>
        <div class="card-name">
          ${name}
          ${player.verified&&html`<i class="fas fa-circle-check verified-tick" title="Verified"/>`}
        </div>
        <div class="card-meta"><i class="fas fa-user-tag"/> ${player.position||'—'}${player.age?' · '+player.age+' yrs':(player.age_range?' · Age '+player.age_range:'')}</div>
        <div class="card-meta"><i class="fas fa-shield-halved"/> ${club}</div>
        <div class="card-meta">
          ${code&&html`<img class="country-flag" src=${'https://flagcdn.com/16x12/'+code+'.png'} alt=${nationality+' flag'} onError=${e=>e.target.style.display='none'}/>`}${nationality}
        </div>
        <div class="player-stats-preview">${getStatPreview(player)}</div>
      </div>
      <div class="card-footer-row">
        <span>View Profile</span>
        <i class="fas fa-arrow-right"/>
      </div>
    </a>`;
  }

  /* CLUB CARD */
  function ClubCard({club}){
    const name=club.name||club.club_name||'Unknown Club';
    const clubId=club.id||club._id;
    const badge=club.badge_url||club.badge||club.logo_url||club.logo;
    const country=club.country||club.nationality||'';
    const code=getCountryCode({country});
    const location=[club.city,club.state||club.region,club.lga||club.local_area].filter(Boolean).join(', ')||'—';
    const squadSize=club.squad_size??club.squadSize??club.player_count??club.players_count??0;
    const initials=name[0].toUpperCase();
    return html`<a href=${'/clubs/'+encodeURIComponent(clubId)} class="card">
      <div class="card-body">
        <div class="card-top">
          <div class="card-avatar" style="border-radius:8px">
            ${badge
              ?html`<img src=${badge} alt=${name} onError=${e=>e.target.style.display='none'}/>`
              :initials}
          </div>
        </div>
        <div class="card-name">
          ${name}
          ${club.verified&&html`<i class="fas fa-circle-check verified-tick"/>`}
        </div>
        <div class="card-meta"><i class="fas fa-location-dot"/> ${location}</div>
        <div class="card-meta"><i class="fas fa-users"/> ${squadSize} players registered</div>
        <div class="card-meta"><i class="fas fa-layer-group"/> ${club.category||club.league||'—'}</div>
        ${country&&html`<div class="card-meta">
          ${code&&html`<img class="country-flag" src=${'https://flagcdn.com/16x12/'+code+'.png'} alt=${country+' flag'} onError=${e=>e.target.style.display='none'}/>`}${country}
        </div>`}
      </div>
      <div class="card-footer-row">
        <span>View Club</span>
        <i class="fas fa-arrow-right"/>
      </div>
    </a>`;
  }

  function SkeletonCard(){
    return html`<div class="card" style="pointer-events:none">
      <div class="card-body">
        <div class="skeleton" style="width:45px;height:45px;border-radius:50%;margin-bottom:0.75rem"/>
        <div class="skeleton" style="width:70%;height:18px;margin-bottom:0.5rem"/>
        <div class="skeleton" style="width:50%;height:14px;margin-bottom:0.4rem"/>
        <div class="skeleton" style="width:60%;height:14px;margin-bottom:0.4rem"/>
      </div>
    </div>`;
  }

  /* POSITIONS FOR FILTER */
  const POSITIONS=['All','Goalkeeper','Defender','Midfielder','Attacker'];

  
/* ═══════════════════════════════════════════════════════════════════════════
   ENEJISTATS CANONICAL REGISTRATION GEO — mirrored from register.html
   Contract: Country(ISO) → Region(dynamic label) → Subregion(dynamic label).
   City/District, detailed address and GPS remain independent fields.
═══════════════════════════════════════════════════════════════════════════ */
function useCanonicalCountries(){
  const [countries,setCountries]=useState([]);
  useEffect(()=>{let cancelled=false; const c=new AbortController();
    fetch('/api/public/countries',{credentials:'include',signal:c.signal})
      .then(r=>r.ok?r.json():Promise.reject(new Error('countries request failed')))
      .then(d=>{if(cancelled)return; const list=Array.isArray(d)?d:(d.countries||d.data||[]);
        setCountries(list.map(x=>({code:x.code||x.v||x.value||x.id,name:x.name||x.l||x.label||x.code||x.v||x.value||x.id,regionLabel:x.region_label||'State / Region',subregionLabel:x.subregion_label||'LGA / Local Area'})).filter(x=>x.code&&x.name));
      }).catch(e=>{if(e.name!=='AbortError')setCountries([]);});
    return()=>{cancelled=true;c.abort();};
  },[]); return countries;
}
function useCanonicalRegions(countryCode){
  const [regions,setRegions]=useState([]),[loading,setLoading]=useState(false),[regionLabel,setRegionLabel]=useState('State / Region');
  useEffect(()=>{if(!countryCode){setRegions([]);setRegionLabel('State / Region');return;} const c=new AbortController();setLoading(true);
    fetch('/api/public/countries/'+encodeURIComponent(String(countryCode).toUpperCase())+'/regions',{credentials:'include',signal:c.signal})
      .then(r=>r.ok?r.json():Promise.reject(new Error('regions request failed'))).then(d=>{const list=Array.isArray(d)?d:(d.regions||[]);setRegions(list.map(x=>typeof x==='string'?x:(x?.name||x?.state||x?.region||'')).filter(Boolean));setRegionLabel(d.region_label||'State / Region');})
      .catch(e=>{if(e.name!=='AbortError')setRegions([]);}).finally(()=>{if(!c.signal.aborted)setLoading(false)}); return()=>c.abort();
  },[countryCode]); return [regions,loading,regionLabel];
}
function useCanonicalSubregions(countryCode,region){
  const [subregions,setSubregions]=useState([]),[loading,setLoading]=useState(false),[subregionLabel,setSubregionLabel]=useState('LGA / Local Area');
  useEffect(()=>{if(!countryCode||!region){setSubregions([]);setSubregionLabel('LGA / Local Area');return;} const c=new AbortController();setLoading(true);
    fetch('/api/public/countries/'+encodeURIComponent(String(countryCode).toUpperCase())+'/regions/'+encodeURIComponent(region)+'/subregions',{credentials:'include',signal:c.signal})
      .then(r=>r.ok?r.json():Promise.reject(new Error('subregions request failed'))).then(d=>{const list=Array.isArray(d)?d:(d.subregions||[]);setSubregions(list.map(x=>typeof x==='string'?x:(x?.name||x?.lga||x?.subregion||'')).filter(Boolean));setSubregionLabel(d.subregion_label||'LGA / Local Area');})
      .catch(e=>{if(e.name!=='AbortError')setSubregions([]);}).finally(()=>{if(!c.signal.aborted)setLoading(false)}); return()=>c.abort();
  },[countryCode,region]); return [subregions,loading,subregionLabel];
}
function CanonicalGeoFields({value,onChange,required=true,showCity=true,showAddress=false,showGps=false,title='Location'}){
  const v=value||{}; const countries=useCanonicalCountries(); const [regions,regionsLoading,regionLabel]=useCanonicalRegions(v.country); const [subregions,subregionsLoading,subregionLabel]=useCanonicalSubregions(v.country,v.state);
  const set=(k,x)=>onChange({...v,[k]:x});
  const resetCountry=code=>onChange({...v,country:code,state:'',lga:'',...(showCity?{city:''}:{}),...(showAddress?{detailedAddress:''}:{})});
  const resetRegion=state=>onChange({...v,state,lga:'',...(showCity?{city:''}:{}),...(showAddress?{detailedAddress:''}:{})});
  const selected=countries.find(c=>String(c.code).toUpperCase()===String(v.country||'').toUpperCase());
  const [search,setSearch]=useState(''),[open,setOpen]=useState(false); const filtered=useMemo(()=>countries.filter(c=>c.name.toLowerCase().includes(search.toLowerCase())).slice(0,40),[countries,search]);
  return html`<div class="canonical-geo" data-geo-source="register">
    ${title&&html`<div class="section-block-title"><i class="fas fa-map-marker-alt"></i> ${title}</div>`}
    <div class="form-row">
      <div class="form-group"><label>Country${required&&html`<span class="req"> *</span>`}</label><div class="smart-select-wrap"><div class="input-group"><input class="form-control" value=${selected?selected.name:search} onInput=${e=>{setSearch(e.target.value);resetCountry('');setOpen(true)}} onFocus=${()=>{setOpen(true);setSearch('')}} placeholder="Search country…" autocomplete="country"/><span class="input-icon"><i class="fas fa-globe-africa"></i></span></div>${open&&filtered.length&&html`<div class="smart-select-results" role="listbox">${filtered.map(c=>html`<div key=${c.code} class="smart-select-item" onMouseDown=${e=>{e.preventDefault();resetCountry(String(c.code).toUpperCase());setSearch('');setOpen(false)}}><span>${c.name}</span><small style="color:var(--muted);margin-left:8px">${c.code}</small></div>`)}</div>`}</div></div>
      <div class="form-group"><label>${regionLabel}${required&&html`<span class="req"> *</span>`}</label><select class="form-control" value=${v.state||''} disabled=${!v.country||regionsLoading} onChange=${e=>resetRegion(e.target.value)}><option value="">${regionsLoading?'Loading…':'Select '+regionLabel.toLowerCase()+'…'}</option>${regions.map(x=>html`<option key=${x} value=${x}>${x}</option>`)}</select></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label>${subregionLabel}${required&&html`<span class="req"> *</span>`}</label><select class="form-control" value=${v.lga||''} disabled=${!v.state||subregionsLoading} onChange=${e=>set('lga',e.target.value)}><option value="">${subregionsLoading?'Loading…':'Select '+subregionLabel.toLowerCase()+'…'}</option>${subregions.map(x=>html`<option key=${x} value=${x}>${x}</option>`)}</select></div>
      ${showCity&&html`<div class="form-group"><label>City / District${required&&html`<span class="req"> *</span>`}</label><input class="form-control" value=${v.city||''} onInput=${e=>set('city',e.target.value)} placeholder="City, town or district" autocomplete="address-level2"/></div>`}
    </div>
    ${showAddress&&html`<div class="form-group"><label>Street / Detailed Address${required&&html`<span class="req"> *</span>`}</label><textarea class="form-control" rows="2" value=${v.detailedAddress||''} onInput=${e=>set('detailedAddress',e.target.value)} placeholder="House number, street, area, town…" autocomplete="street-address"></textarea></div>`}
  </div>`;
}

function App(){
    const [tab,setTab]=useState('players');
    const [items,setItems]=useState([]);
    const [loading,setLoading]=useState(true);
    const [page,setPage]=useState(1);
    const [totalPages,setTotalPages]=useState(1);
    const [search,setSearch]=useState('');
    const [typeaheadItems,setTypeaheadItems]=useState([]);
    const [showTypeahead,setShowTypeahead]=useState(false);
    const [sidebarOpen,setSidebarOpen]=useState(false);
    const [filters,setFilters]=useState({position:'All',country:'',state:'All',lga:'All',gender:'All',verified:'All'});
    const geoCountries=useCanonicalCountries(); const [geoRegions,geoRegionsLoading,geoRegionLabel]=useCanonicalRegions(filters.country); const [geoSubregions,geoSubregionsLoading,geoSubregionLabel]=useCanonicalSubregions(filters.country,filters.state==='All'?'':filters.state);
    const searchRef=useRef();
    const debounceRef=useRef();
    const requestRef=useRef(0);

    const getJson=async(url)=>{
      const response=await fetch(url,{headers:{Accept:'application/json'}});
      if(!response.ok)throw new Error('Request failed ('+response.status+')');
      return response.json();
    };

    const getItems=(json,keys)=>{
      if(Array.isArray(json))return json;
      for(const key of keys)if(Array.isArray(json&&json[key]))return json[key];
      return [];
    };

    // Read ?type= from URL
    useEffect(()=>{
      const params=new URLSearchParams(window.location.search);
      const t=params.get('type');
      if(t==='clubs')setTab('clubs');
    },[]);

    // Live: a new or changed player / club appears in the list without a page reload.
    const live=useLiveVersion(['players','clubs','player_stats','stat_submission_players'],6000);
    const liveSeen=useRef(live);
    const fetchData=useCallback(async()=>{
      const requestId=++requestRef.current;
      const background=liveSeen.current!==live;      // a live update reloads behind what is on screen
      liveSeen.current=live;
      if(!background)setLoading(true);
      try{
        let url;
        if(tab==='players'){
          const params=new URLSearchParams({page,limit:12});
          if(filters.position&&filters.position!=='All')params.set('position',filters.position);
          if(filters.country)params.set('country',filters.country); if(filters.state&&filters.state!=='All')params.set('state',filters.state); if(filters.lga&&filters.lga!=='All')params.set('lga',filters.lga);
          if(filters.verified==='true')params.set('verified','true');
          if(search)params.set('q',search);
          url='/api/public/players?'+params;
        }else{
          const params=new URLSearchParams({page,limit:12});
          if(filters.country)params.set('country',filters.country); if(filters.state&&filters.state!=='All')params.set('state',filters.state); if(filters.lga&&filters.lga!=='All')params.set('lga',filters.lga);
          if(search)params.set('q',search);
          url='/api/public/clubs?'+params;
        }
        const json=await getJson(url);
        if(requestId!==requestRef.current)return;
        setItems(getItems(json,['data','players','clubs']));
        const pages=Number(json.pages||json.total_pages||json.totalPages||1);
        setTotalPages(Number.isFinite(pages)&&pages>0?pages:1);
      }catch(err){
        console.error(err);
        if(requestId===requestRef.current&&!background){
          setItems([]);
          setTotalPages(1);
        }
      }finally{
        if(requestId===requestRef.current)setLoading(false);
      }
    },[tab,page,filters,search,live]);

    useEffect(()=>{setPage(1);},[tab,filters,search]);
    useEffect(()=>{fetchData();},[fetchData]);

    const handleSearchInput=e=>{
      const val=e.target.value;
      setSearch(val);
      clearTimeout(debounceRef.current);
      if(val.length<2){setTypeaheadItems([]);setShowTypeahead(false);return;}
      debounceRef.current=setTimeout(async()=>{
        try{
          const [pr,cr]=await Promise.all([
            getJson('/api/public/players?q='+encodeURIComponent(val)+'&limit=5'),
            getJson('/api/public/clubs?q='+encodeURIComponent(val)+'&limit=3')
          ]);
          const players=getItems(pr,['data','players']).map(p=>({...p,_type:'player'}));
          const clubs=getItems(cr,['data','clubs']).map(c=>({...c,_type:'club'}));
          setTypeaheadItems([...players,...clubs]);
          setShowTypeahead(true);
        }catch(e){setShowTypeahead(false);}
      },300);
    };

    const setFilter=(k,v)=>setFilters(f=>({...f,[k]:v}));

    const SidebarContent=()=>html`<div>
      <div class="sidebar-head">Filters <button style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:0.8rem" onClick=${()=>setFilters({position:'All',country:'',state:'All',lga:'All',gender:'All',verified:'All'})}>Reset</button></div>
      <div class="filter-group"><label class="filter-label">Country</label><select class="filter-select" value=${filters.country} onChange=${e=>setFilters(f=>({...f,country:e.target.value,state:'All',lga:'All'}))}><option value="">All Countries</option>${geoCountries.map(c=>html`<option key=${c.code} value=${String(c.code).toUpperCase()}>${c.name}</option>`)}</select></div>
      <div class="filter-group"><label class="filter-label">${geoRegionLabel}</label><select class="filter-select" value=${filters.state} disabled=${!filters.country||geoRegionsLoading} onChange=${e=>setFilters(f=>({...f,state:e.target.value,lga:'All'}))}><option value="All">All ${geoRegionLabel}s</option>${geoRegions.map(x=>html`<option key=${x} value=${x}>${x}</option>`)}</select></div>
      <div class="filter-group"><label class="filter-label">${geoSubregionLabel}</label><select class="filter-select" value=${filters.lga} disabled=${!filters.state||filters.state==='All'||geoSubregionsLoading} onChange=${e=>setFilter('lga',e.target.value)}><option value="All">All ${geoSubregionLabel}s</option>${geoSubregions.map(x=>html`<option key=${x} value=${x}>${x}</option>`)}</select></div>
      ${tab==='players'&&html`<div class="filter-group">
        <label class="filter-label">Position</label>
        <select class="filter-select" value=${filters.position} onChange=${e=>setFilter('position',e.target.value)}>
          ${POSITIONS.map(p=>html`<option key=${p} value=${p}>${p}</option>`)}
        </select>
      </div>`}
      <div class="filter-group">
        <label class="filter-label">Verified Only</label>
        <select class="filter-select" value=${filters.verified} onChange=${e=>setFilter('verified',e.target.value)}>
          <option value="All">All</option>
          <option value="true">Verified ✓</option>
        </select>
      </div>
    </div>`;

    return html`<div>
      <${Header}/>
      <div class="hero-strip">
        <h1><i class="fas fa-search"/> Browse Players & Clubs</h1>
        <p>Discover verified football talent across Nigeria and Africa</p>
      </div>

      <div class="search-bar">
        <div class="search-wrap">
          <div class="search-input-row">
            <i class="fas fa-search"/>
            <input
              ref=${searchRef}
              type="text"
              placeholder="Search players or clubs…"
              value=${search}
              onInput=${handleSearchInput}
              onFocus=${()=>typeaheadItems.length>0&&setShowTypeahead(true)}
              onBlur=${()=>setTimeout(()=>setShowTypeahead(false),200)}
            />
            ${search&&html`<button style="background:none;border:none;color:var(--muted);cursor:pointer" onClick=${()=>{setSearch('');setTypeaheadItems([]);setShowTypeahead(false);}}>
              <i class="fas fa-times"/>
            </button>`}
          </div>
          <div class=${'typeahead'+(showTypeahead?' active':'')}>
            ${typeaheadItems.filter(i=>i._type==='player').length>0&&html`<div class="typeahead-header">Players</div>`}
            ${typeaheadItems.filter(i=>i._type==='player').map(p=>html`<div key=${p.id||p._id} class="typeahead-item" onClick=${()=>window.location.href='/players/'+encodeURIComponent((p.id||p._id))}>
              <div class="ta-avatar">${(p.name||p.fullName||'?')[0]}</div>
              <div><div class="ta-name">${p.name||p.fullName||'Unknown Player'}</div><div class="ta-meta">${p.position||''} · ${p.club||p.currentClub||p.current_club||''}</div></div>
            </div>`)}
            ${typeaheadItems.filter(i=>i._type==='club').length>0&&html`<div class="typeahead-header">Clubs</div>`}
            ${typeaheadItems.filter(i=>i._type==='club').map(c=>html`<div key=${c.id||c._id} class="typeahead-item" onClick=${()=>window.location.href='/clubs/'+encodeURIComponent((c.id||c._id))}>
              <div class="ta-avatar" style="border-radius:4px">${(c.name||c.club_name||'?')[0]}</div>
              <div><div class="ta-name">${c.name||c.club_name||'Unknown Club'}</div><div class="ta-meta">${c.city||c.state||c.region||''}</div></div>
            </div>`)}
            ${typeaheadItems.length===0&&html`<div style="padding:1rem;color:var(--muted);font-size:0.9rem">No results found</div>`}
          </div>
        </div>
      </div>

      <div class="main-wrap">
        <!-- SIDEBAR desktop -->
        <div class=${'sidebar'+(sidebarOpen?' mobile-active':'')}>
          <${SidebarContent}/>
        </div>
        ${sidebarOpen&&html`<div class="sidebar-overlay active" onClick=${()=>setSidebarOpen(false)}/>`}

        <div>
          <button class="filter-toggle" onClick=${()=>setSidebarOpen(true)}>
            <i class="fas fa-sliders"/> Filters
          </button>
          <div class="tab-bar">
            <button class=${'tab-btn'+(tab==='players'?' active':'')} onClick=${()=>setTab('players')}>
              <i class="fas fa-user"/> Players
            </button>
            <button class=${'tab-btn'+(tab==='clubs'?' active':'')} onClick=${()=>setTab('clubs')}>
              <i class="fas fa-shield-halved"/> Clubs
            </button>
          </div>

          ${loading?html`<div class="results-grid">${Array(9).fill(0).map((_,i)=>html`<${SkeletonCard} key=${i}/>`)}</div>`:
            items.length===0?html`<div class="empty-state"><i class="fas fa-search"/><h3>No results found</h3><p>Try adjusting your filters or search term.</p></div>`:
            html`<div class="results-grid">
              ${tab==='players'?items.map(p=>html`<${PlayerCard} key=${p.id} player=${p}/>`):items.map(c=>html`<${ClubCard} key=${c.id} club=${c}/>`)}
            </div>`}

          ${!loading&&totalPages>1&&html`<div class="pagination">
            <button class="page-btn" disabled=${page===1} onClick=${()=>setPage(p=>p-1)}><i class="fas fa-chevron-left"/></button>
            ${Array.from({length:Math.min(totalPages,7)},(_,i)=>{
              const p=i+1;
              return html`<button key=${p} class=${'page-btn'+(p===page?' active':'')} onClick=${()=>setPage(p)}>${p}</button>`;
            })}
            <button class="page-btn" disabled=${page===totalPages} onClick=${()=>setPage(p=>p+1)}><i class="fas fa-chevron-right"/></button>
          </div>`}

          <div class="paywall-hint">
            <i class="fas fa-lock"/> <strong>Full stats and contact details</strong> are visible to registered users.
            <a href="/register"> Create a free account</a> or <a href="/pricing"> upgrade your plan</a> to unlock everything.
          </div>
        </div>
      </div>
      <${Footer}/>
    </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
})();
