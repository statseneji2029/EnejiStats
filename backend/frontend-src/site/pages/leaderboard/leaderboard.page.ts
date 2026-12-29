// @ts-nocheck
/**
 * EnejiStats — Leaderboard page.
 *
 * Moved from the inline script of templates/leaderboard.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './leaderboard.css';
import { useLiveVersion } from '../../lib/live';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useCallback,useMemo,useRef}=preactHooks;
  const html=htm.bind(h);
  const year=new Date().getFullYear();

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
          <a href="/leaderboard" class="active">Leaderboard</a>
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
        <a href="/leaderboard" class="active" onClick=${()=>setOpen(false)}>Leaderboard</a>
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

  const POSITIONS=['All','Goalkeeper','Defender','Midfielder','Attacker'];
  const STATES_LIST=['All'];
  const PERIODS=['all_time','monthly','weekly'];
  function RankMedal({rank}){
    const cls=rank===1?'rank-1':rank===2?'rank-2':rank===3?'rank-3':'rank-other';
    return html`<span class=${'rank-medal '+cls}>${rank}</span>`;
  }

  function TrendIcon({trend}){
    if(trend==='up')return html`<i class="fas fa-arrow-up trend-up" title="Moving up"/>`;
    if(trend==='down')return html`<i class="fas fa-arrow-down trend-down" title="Moving down"/>`;
    return html`<i class="fas fa-minus trend-same" title="No change"/>`;
  }

  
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
    const [period,setPeriod]=useState('all_time');
    const [posFilter,setPosFilter]=useState('All');
    const [competition,setCompetition]=useState('All');
    const [players,setPlayers]=useState([]);
    const [clubs,setClubs]=useState([]);
    const [spotlight,setSpotlight]=useState(null);
    const [loading,setLoading]=useState(true);
    const [page,setPage]=useState(1);
    const [totalPages,setTotalPages]=useState(1);
    const [countryCode,setCountryCode]=useState('');
    const [stateFilter,setStateFilter]=useState('All');
    const [lgaFilter,setLgaFilter]=useState('All');
    const geoCountries=useCanonicalCountries(); const [regions,regionsLoading,regionLabel]=useCanonicalRegions(countryCode); const [subregions,subregionsLoading,subregionLabel]=useCanonicalSubregions(countryCode,stateFilter==='All'?'':stateFilter);

    const [loadError,setLoadError]=useState('');
    const [reloadKey,setReloadKey]=useState(0);
    const PAGE_SIZE=10;

    // Live: the rankings follow approved statistics without a page reload.
    const live=useLiveVersion(['leaderboard','stat_submissions','stat_submission_players','player_stats','players','clubs'],6000);
    const liveSeen=useRef(live);
    useEffect(()=>{
      const background=liveSeen.current!==live;      // a live update reloads behind what is on screen
      liveSeen.current=live;
      const load=async()=>{
        if(!background)setLoading(true);
        try{
          const params=new URLSearchParams({period,limit:50});
          if(countryCode)params.set('country',countryCode); if(stateFilter!=='All')params.set('state',stateFilter); if(lgaFilter!=='All')params.set('lga',lgaFilter);
          if(posFilter!=='All')params.set('position',posFilter);
          const getJson=u=>fetch(u).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();});
          const list=(v,key)=>Array.isArray(v)?v:(v&&Array.isArray(v.data)?v.data:(v&&Array.isArray(v[key])?v[key]:[]));
          const [pRes,cRes,spRes]=await Promise.allSettled([
            getJson('/api/public/leaderboard/players?'+params),
            getJson('/api/public/leaderboard/clubs?'+params),
            getJson('/api/public/leaderboard/spotlight'),
          ]);
          // Rankings are only ever shown from the live service; a failed request shows a notice, never stand-in rows.
          if(background&&(pRes.status==='rejected'||cRes.status==='rejected'))return;   // keep what is on screen
          if(pRes.status==='fulfilled'){setPlayers(list(pRes.value,'players'));setTotalPages(pRes.value&&pRes.value.pages||1);}
          else setPlayers([]);
          setClubs(cRes.status==='fulfilled'?list(cRes.value,'clubs'):[]);
          const sp=spRes.status==='fulfilled'?(spRes.value&&spRes.value.player||spRes.value):null;
          setSpotlight(sp&&typeof sp==='object'&&(sp.id||sp.name)?sp:null);
          setLoadError(pRes.status==='rejected'||cRes.status==='rejected'?'The leaderboard could not be loaded. Check your connection and try again.':'');
        }catch(e){
          if(background)return;
          setPlayers([]);setClubs([]);setSpotlight(null);
          setLoadError('The leaderboard could not be loaded. Check your connection and try again.');
        }finally{setLoading(false);}
      };
      load();
    },[period,posFilter,countryCode,stateFilter,lgaFilter,reloadKey,live]);

    const activeList=tab==='players'?players:clubs;
    const filteredList=useMemo(()=>{
      let list=activeList;
      if(tab==='players'&&posFilter!=='All')list=list.filter(p=>p.position===posFilter);
      if(stateFilter!=='All')list=list.filter(x=>x.state===stateFilter); if(lgaFilter!=='All')list=list.filter(x=>x.lga===lgaFilter);
      return list;
    },[activeList,tab,posFilter,stateFilter,lgaFilter]);
    const paginated=filteredList.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE);
    const pages=Math.max(1,Math.ceil(filteredList.length/PAGE_SIZE));

    useEffect(()=>setPage(1),[tab,posFilter,countryCode,stateFilter,lgaFilter,period]);

    return html`<div>
      <${Header}/>
      <section class="hero">
        <h1><i class="fas fa-trophy" style="color:var(--gold)"/> Live Leaderboard</h1>
        <p>Real-time rankings based on verified match data — updated after every approved report</p>
        <span class="live-badge">Live Rankings</span>
      </section>
      ${loadError&&html`<div role="alert" style="max-width:1100px;margin:1rem auto 0;padding:0.85rem 1rem;border:1px solid rgba(248,113,113,.45);background:rgba(127,29,29,.35);color:#fecaca;border-radius:10px;display:flex;gap:0.75rem;align-items:center;justify-content:space-between;flex-wrap:wrap">
        <span><i class="fas fa-triangle-exclamation"/> ${loadError}</span>
        <button type="button" class="btn-gold" style="padding:0.4rem 0.9rem" onClick=${()=>setReloadKey(k=>k+1)}>Try again</button>
      </div>`}

      <div class="filter-bar">
        <div class="filters-inner">
          <select class="filter-select" value=${period} onChange=${e=>{setPeriod(e.target.value)}}>
            <option value="all_time">All Time</option>
            <option value="monthly">This Month</option>
            <option value="weekly">This Week</option>
          </select>
          <select class="filter-select" value=${countryCode} onChange=${e=>{setCountryCode(e.target.value);setStateFilter('All');setLgaFilter('All');}}>
            <option value="">All Countries</option>${geoCountries.map(c=>html`<option key=${c.code} value=${String(c.code).toUpperCase()}>${c.name}</option>`)}
          </select>
          <select class="filter-select" value=${stateFilter} disabled=${!countryCode||regionsLoading} onChange=${e=>{setStateFilter(e.target.value);setLgaFilter('All');}}>
            ${['All',...regions].map(s=>html`<option key=${s} value=${s}>${s==='All'?'All '+regionLabel+'s':s}</option>`)}
          </select>
          <select class="filter-select" value=${lgaFilter} disabled=${!stateFilter||stateFilter==='All'||subregionsLoading} onChange=${e=>setLgaFilter(e.target.value)}>
            ${['All',...subregions].map(s=>html`<option key=${s} value=${s}>${s==='All'?'All '+subregionLabel+'s':s}</option>`)}
          </select>
          ${tab==='players'&&html`<select class="filter-select" value=${posFilter} onChange=${e=>setPosFilter(e.target.value)}>
            ${POSITIONS.map(p=>html`<option key=${p} value=${p}>${p==='All'?'All Positions':p}</option>`)}
          </select>`}
          <select class="filter-select" value=${competition} onChange=${e=>setCompetition(e.target.value)}>
            <option value="All">All Competitions</option>
            <option value="npfl">NPFL</option>
            <option value="nwfl">NWFL</option>
            <option value="nfl">NLO</option>
          </select>
        </div>
      </div>

      <div class="content-area">
        <!-- SPOTLIGHT -->
        ${spotlight&&html`<div class="spotlight-card">
          <div class="sp-avatar">${(spotlight.name||'?')[0]}</div>
          <div style="flex:1;min-width:0">
            <div class="spotlight-badge"><i class="fas fa-star"/> Spotlight Player</div>
            <div class="spotlight-name">${spotlight.name}</div>
            <div class="spotlight-meta">${spotlight.position||''} · ${spotlight.club||''} · ${spotlight.state||''}</div>
            <div class="spotlight-stats">
              <div class="sp-stat"><div class="sp-stat-val">${spotlight.rating||'—'}</div><div class="sp-stat-label">Rating</div></div>
              <div class="sp-stat"><div class="sp-stat-val">${spotlight.goals??'—'}</div><div class="sp-stat-label">Goals</div></div>
              <div class="sp-stat"><div class="sp-stat-val">${spotlight.matches||'—'}</div><div class="sp-stat-label">Matches</div></div>
            </div>
          </div>
          <a href=${'/players/'+encodeURIComponent(spotlight.id)} style="background:var(--gold);color:#0f172a;padding:0.6rem 1.2rem;border-radius:8px;font-weight:700;font-size:0.85rem;align-self:flex-start;white-space:nowrap">
            View Profile
          </a>
        </div>`}

        <div class="tab-bar">
          <button class=${'tab-btn'+(tab==='players'?' active':'')} onClick=${()=>setTab('players')}>
            <i class="fas fa-user"/> Players
          </button>
          <button class=${'tab-btn'+(tab==='clubs'?' active':'')} onClick=${()=>setTab('clubs')}>
            <i class="fas fa-shield-halved"/> Clubs
          </button>
        </div>

        ${loading?html`<div class="lb-table-wrap">
          <table class="lb-table"><thead><tr><th>Rank</th><th>Name</th><th>State</th><th>Rating/Pts</th></tr></thead>
          <tbody>${Array(10).fill(0).map((_,i)=>html`<tr key=${i}><td colspan="4"><div class="skeleton" style="height:28px;margin:4px 0"/></td></tr>`)}</tbody></table>
        </div>`:html`
        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead>
              <tr>
                <th style="width:60px">Rank</th>
                <th>${tab==='players'?'Player':'Club'}</th>
                <th>${tab==='players'?'Position':'State'}</th>
                ${tab==='players'?html`<th>Goals</th><th>Assists</th><th>Matches</th>`:html`<th>Wins</th><th>GF</th><th>Squad</th>`}
                <th>${tab==='players'?'Rating':'Points'}</th>
                <th>Trend</th>
                <th/>
              </tr>
            </thead>
            <tbody>
              ${paginated.map((item,i)=>{
                const absRank=(page-1)*PAGE_SIZE+i+1;
                const href=tab==='players'?'/players/'+encodeURIComponent(item.id):'/clubs/'+encodeURIComponent(item.id);
                return html`<tr key=${item.id} onClick=${()=>window.location.href=href}>
                  <td><${RankMedal} rank=${item.rank||absRank}/></td>
                  <td>
                    <div class="player-cell">
                      <div class="player-avatar">${(item.name||'?')[0]}</div>
                      <div>
                        <div class="player-name">
                          ${item.name}
                          ${item.verified&&html`<i class="fas fa-circle-check verified-tick"/>`}
                        </div>
                        <div class="player-sub">${tab==='players'?item.club:item.state}</div>
                      </div>
                    </div>
                  </td>
                  <td style="color:var(--muted)">${tab==='players'?item.position:item.state}</td>
                  ${tab==='players'?html`<td>${item.goals??'—'}</td><td>${item.assists??'—'}</td><td>${item.matches||'—'}</td>`:html`<td>${item.wins||'—'}</td><td>${item.goals_for||'—'}</td><td>${item.squad_size||'—'}</td>`}
                  <td><span class="rating-pill">${tab==='players'?item.rating:item.points}</span></td>
                  <td><${TrendIcon} trend=${item.trend||'same'}/></td>
                  <td><a href=${href} class="view-link">View →</a></td>
                </tr>`;
              })}
              ${paginated.length===0&&html`<tr><td colspan="9" style="text-align:center;padding:2.5rem 1rem;color:var(--muted);cursor:default">
                <i class="fas fa-ranking-star" style="font-size:1.6rem;display:block;margin-bottom:0.6rem;color:var(--gold)"/>
                ${loadError?'Rankings are unavailable right now.':'No '+(tab==='players'?'players':'clubs')+' are ranked for these filters yet.'}
              </td></tr>`}
            </tbody>
          </table>
        </div>`}

        ${!loading&&pages>1&&html`<div class="pagination">
          <button class="page-btn" disabled=${page===1} onClick=${()=>setPage(p=>p-1)}><i class="fas fa-chevron-left"/></button>
          ${Array.from({length:pages},(_,i)=>html`<button key=${i+1} class=${'page-btn'+(page===i+1?' active':'')} onClick=${()=>setPage(i+1)}>${i+1}</button>`)}
          <button class="page-btn" disabled=${page===pages} onClick=${()=>setPage(p=>p+1)}><i class="fas fa-chevron-right"/></button>
        </div>`}

        <div class="cta-banner">
          <h2>Get on the Leaderboard</h2>
          <p>Register as a player or club and request verified match stats to start climbing the rankings.</p>
          <a href="/register" class="btn-gold"><i class="fas fa-user-plus"/> Register Free</a>
        </div>
      </div>
      <${Footer}/>
    </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
})();
