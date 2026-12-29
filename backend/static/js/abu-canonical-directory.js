/* ABU canonical club, venue and location autocomplete.
 * Uses the existing auth.py and location_module.py public APIs; no local data store.
 */
(function () {
  'use strict';
  if (window.__abuCanonicalDirectoryBound) return;
  window.__abuCanonicalDirectoryBound = true;

  const API = {
    clubs: '/api/public/clubs',
    venues: '/api/public/venues',
    countries: '/api/public/countries',
    regions: code => `/api/public/countries/${encodeURIComponent(code)}/regions`,
    subregions: (code, region) => `/api/public/countries/${encodeURIComponent(code)}/regions/${encodeURIComponent(region)}/subregions`
  };
  // Shared read-only API used by both Match Centre frontends. All directory
  // requests pass through the same cache/error handling and endpoint definitions.
  window.ABUCanonicalDirectory = Object.freeze({
    countries: () => get(API.countries),
    regions: code => get(API.regions(String(code || '').toUpperCase())),
    subregions: (code, region) => get(API.subregions(String(code || '').toUpperCase(), region)),
    venues: query => get(`${API.venues}?${new URLSearchParams(query || {}).toString()}`),
    clubs: query => get(`${API.clubs}?${new URLSearchParams(query || {}).toString()}`)
  });
  const cache = new Map();
  const timers = new WeakMap();
  const norm = v => String(v || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const get = async (url) => {
    if (cache.has(url)) return cache.get(url);
    const promise = fetch(url, {credentials:'same-origin', headers:{'Accept':'application/json'}})
      .then(r => { if (!r.ok) throw new Error(`Directory request failed (${r.status})`); return r.json(); });
    cache.set(url, promise);
    try { return await promise; } catch (e) { cache.delete(url); throw e; }
  };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const emit = el => { el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); };
  const fieldText = el => {
    const id = el.id;
    const labels = id ? [...document.querySelectorAll(`label[for="${CSS.escape(id)}"]`)] : [];
    const wrapper = el.closest('.form-group,.form-field,.field-group,.form-row') || el.parentElement;
    const nearbyLabel = wrapper?.querySelector('label');
    const previous = el.previousElementSibling?.matches('label') ? el.previousElementSibling : null;
    return norm([el.name,el.id,el.placeholder,el.getAttribute('aria-label'),el.dataset.field,
      ...labels.map(x=>x.textContent), nearbyLabel?.textContent, previous?.textContent].join(' '));
  };
  const isExcluded = el => /search history|search match|search players|search teams|search country directory/.test(fieldText(el));
  const isVenue = el => /venue|stadium|ground|pitch|field name|home ground/.test(fieldText(el)) && !isExcluded(el);
  const isClub = el => /club name|club search|affiliated club|home team|away team/.test(fieldText(el)) && !/team name.*readonly/.test(fieldText(el)) && !isExcluded(el);
  const isCountry = el => /country/.test(fieldText(el)) && !/search/.test(fieldText(el));
  const isRegion = el => /\bstate\b|\bregion\b|\bprovince\b|\bcounty\b/.test(fieldText(el)) && !/competition|league|category/.test(fieldText(el));
  const isSubregion = el => /\blga\b|local government|district|subregion|county area/.test(fieldText(el)) && !/competition|league|category/.test(fieldText(el));
  const isCity = el => /\bcity\b|\btown\b/.test(fieldText(el));
  const isAddress = el => /address|location details|full address|detailed address/.test(fieldText(el));

  function ensureStyle() {
    if (document.getElementById('abu-directory-style')) return;
    const st=document.createElement('style'); st.id='abu-directory-style';
    st.textContent=`
      .abu-dir-wrap{position:relative!important}
      .abu-dir-panel{position:absolute;z-index:100000;top:calc(100% + 5px);left:0;right:0;max-height:min(390px,65vh);overflow:auto;background:#fff;color:#172033;border:1px solid #dbe2ea;border-radius:13px;box-shadow:0 14px 38px rgba(15,23,42,.18);padding:7px}
      .abu-dir-item{display:block;width:100%;text-align:left;border:0;background:#fff;color:inherit;padding:11px 12px;border-radius:9px;cursor:pointer}
      .abu-dir-item:hover,.abu-dir-item:focus{background:#f1f5f9;outline:2px solid #93c5fd}
      .abu-dir-title{font-weight:700;font-size:14px;margin-bottom:4px}
      .abu-dir-meta{font-size:12px;line-height:1.5;color:#64748b}
      .abu-dir-empty{padding:12px;color:#64748b;font-size:13px}
      .abu-dir-chip{display:inline-block;border-radius:99px;background:#eff6ff;color:#1d4ed8;padding:2px 8px;font-size:11px;margin:3px 4px 0 0}
    `;
    document.head.appendChild(st);
  }
  const panels = new WeakMap();
  function positionPanel(input, panel) {
    const r=input.getBoundingClientRect();
    panel.style.position='fixed';
    panel.style.left=Math.max(6,r.left)+'px';
    panel.style.top=Math.min(window.innerHeight-40,r.bottom+5)+'px';
    panel.style.width=Math.max(220,r.width)+'px';
    panel.style.maxWidth='calc(100vw - 12px)';
  }
  function panelFor(input) {
    ensureStyle();
    let panel=panels.get(input);
    if(!panel || !panel.isConnected){
      panel=document.createElement('div'); panel.className='abu-dir-panel'; panel.hidden=true;
      panel.setAttribute('role','listbox'); panel._abuInput=input;
      document.body.appendChild(panel); panels.set(input,panel);
    }
    positionPanel(input,panel);
    return panel;
  }
  function hide(input){ const p=panels.get(input); if(p)p.hidden=true; }
  function findField(container, predicate) {
    const fields=[...container.querySelectorAll('input,textarea,select')];
    return fields.find(predicate);
  }
  function setValue(el,value){
    if(!el || value==null || value==='') return;
    if(el.tagName==='SELECT' && ![...el.options].some(o=>norm(o.value)===norm(value)||norm(o.textContent)===norm(value))){
      const opt=document.createElement('option'); opt.value=value; opt.textContent=value; el.appendChild(opt);
    }
    el.value=value; emit(el);
  }
  function formScope(input){
    return input.closest('form') || input.closest('[role="dialog"],.modal-box,.modal-body,.modal-overlay,.form-section,.sr-section') || document.getElementById('root') || document;
  }
  function fillRelated(input, data, kind) {
    const scope=formScope(input);
    const fields=[...scope.querySelectorAll('input,textarea,select')];
    const eligible=el=>el!==input&&!isExcluded(el);
    const pick=pred=>fields.find(el=>eligible(el)&&pred(fieldText(el)));
    const put=(pred,val)=>{const el=pick(pred);if(el&&val!=null&&val!=='')setValue(el,val);};
    const regionLabel=norm(data.region_label||data.venue_region_label||'');
    const subregionLabel=norm(data.subregion_label||data.venue_subregion_label||'');
    const regionField=fields.find(el=>eligible(el)&&regionLabel&&fieldText(el).includes(regionLabel))
      ||pick(t=>/\bstate\b|\bregion\b|\bprovince\b|\bcounty\b/.test(t)&&!/competition|league|category/.test(t));
    const subregionField=fields.find(el=>eligible(el)&&el!==regionField&&subregionLabel&&fieldText(el).includes(subregionLabel))
      ||fields.find(el=>eligible(el)&&el!==regionField&&(/\blga\b|local government|district|subregion|county area/.test(fieldText(el))));
    if(kind==='venue'){
      put(t=>/venue id|stadium id|ground id/.test(t),data.venue_id||data.id||data._id);
      const countryField=fields.find(el=>eligible(el)&&/\bcountry\b/.test(fieldText(el))&&!/country code/.test(fieldText(el)));
      if(countryField){
        const code=data.country_code||data.country_iso||data.venue_country_code||'';
        const countryValue=countryField.tagName==='SELECT'&&code?code:(data.country||data.country_name||data.venue_country||code);
        if(countryValue)setValue(countryField,countryValue);
      }
      const regionValue=/province/.test(regionLabel)?(data.province||data.region):( /county/.test(regionLabel)?(data.county||data.region):(data.state||data.region||data.province||data.county));
      if(regionField&&regionValue)setValue(regionField,regionValue);
      else {
        put(t=>/^state\b/.test(t),data.state);
        put(t=>/^province\b/.test(t),data.province);
        put(t=>/^county\b/.test(t),data.county);
      }
      const subValue=/county/.test(subregionLabel)?(data.subregion||data.county):(data.lga||data.local_area||data.subregion||data.district);
      if(subregionField&&subValue)setValue(subregionField,subValue);
      put(t=>/\bcity\b|\btown\b/.test(t),data.city||data.town);
      put(t=>/address|location details|full address|detailed address/.test(t),data.full_address||data.detailed_address||data.venue_detailed_address||data.address||data.venue_address);
      put(t=>/venue type|pitch type|field type|stadium type/.test(t),data.venue_type||data.field_type||data.pitch_type);
      put(t=>/surface type/.test(t),data.surface_type);
      put(t=>/venue capacity|stadium capacity|capacity/.test(t),data.capacity||data.venue_capacity);
      input.dataset.selectedVenueId=data.venue_id||data.id||data._id||'';
      input.dataset.selectedVenue=JSON.stringify(data);
    } else {
      put(t=>/club id/.test(t),data.club_id||data.id);
      const countryField=fields.find(el=>eligible(el)&&/\bcountry\b/.test(fieldText(el))&&!/country code/.test(fieldText(el)));
      if(countryField)setValue(countryField,data.country||data.country_name||'');
      const regionValue=/province/.test(regionLabel)?(data.province||data.region):( /county/.test(regionLabel)?(data.county||data.region):(data.state||data.region||data.province||data.county));
      if(regionField&&regionValue)setValue(regionField,regionValue);
      else {put(t=>/^state\b/.test(t),data.state);put(t=>/^province\b/.test(t),data.province);put(t=>/^county\b/.test(t),data.county);}
      const subValue=/county/.test(subregionLabel)?(data.subregion||data.county):(data.lga||data.local_area||data.subregion||data.district);
      if(subregionField&&subValue)setValue(subregionField,subValue);
      put(t=>/\bcity\b|\btown\b/.test(t),data.city);
      put(t=>/address|location details|full address|detailed address/.test(t),data.detailed_address||data.address);
      put(t=>/venue|stadium|home ground/.test(t),data.venue_name||data.home_ground||data.stadium);
      input.dataset.selectedClubId=data.club_id||data.id||'';
      input.dataset.selectedClub=JSON.stringify(data);
    }
  }

  function renderItems(input, rows, kind) {
    const p=panelFor(input); p.innerHTML='';
    if(!rows.length){p.innerHTML='<div class="abu-dir-empty">No matching registered '+(kind==='venue'?'venues':'clubs')+' found.</div>';p.hidden=false;return;}
    rows.forEach(row=>{
      const name=kind==='venue'?(row.venue_name||row.name||row.stadium_name||row.stadium):(row.club_name||row.name||row.team_name);
      const loc=[row.country,row.city,row.state,row.region,row.province,row.county,row.lga||row.local_area||row.subregion].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(' · ');
      const detail=kind==='venue'?[row.venue_type||'Venue type not specified',row.full_address||row.address||row.venue_address].filter(Boolean).join(' · '):[row.level||row.club_level,row.home_ground||row.venue_name].filter(Boolean).join(' · ');
      const b=document.createElement('button'); b.type='button'; b.className='abu-dir-item';
      b.innerHTML=`<div class="abu-dir-title">${esc(name||'Unnamed')}</div><div class="abu-dir-meta">${esc(loc||'Location not provided')}<br>${esc(detail)}</div>`;
      b.addEventListener('click',()=>{
        input.dataset.abuSelecting='1';
        setValue(input,name||'');
        delete input.dataset.abuSelecting;
        fillRelated(input,row,kind);
        input.dispatchEvent(new CustomEvent('abu:directory-selected',{bubbles:true,detail:{kind,row}}));
        hide(input);
      });
      p.appendChild(b);
    });
    p.hidden=false;
  }
  async function searchDirectory(input,kind){
    const q=input.value.trim(); if(q.length<2){hide(input);return;}
    try{
      const url=kind==='venue'?`${API.venues}?search=${encodeURIComponent(q)}&limit=30`:`${API.clubs}?search=${encodeURIComponent(q)}&limit=30`;
      const data=await get(url); const rows=kind==='venue'?(data.venues||data.results||[]):(data.clubs||data.results||[]);
      renderItems(input,rows,kind);
    }catch(e){const p=panelFor(input);p.innerHTML='<div class="abu-dir-empty">Directory suggestions are temporarily unavailable. You can continue entering the details manually.</div>';p.hidden=false;}
  }
  function attachDirectory(input,kind){
    if(input.dataset.abuDirectory==='1')return; input.dataset.abuDirectory='1';
    input.setAttribute('autocomplete','off');
    input.addEventListener('input',()=>{
      if(input.dataset.abuSelecting==='1')return;
      clearTimeout(timers.get(input));
      timers.set(input,setTimeout(()=>searchDirectory(input,kind),220));
      if(input.dataset.selectedVenueId && kind==='venue' && input.value!==((JSON.parse(input.dataset.selectedVenue||'{}').venue_name)||'')){delete input.dataset.selectedVenueId;delete input.dataset.selectedVenue;}
      if(input.dataset.selectedClubId && kind==='club' && input.value!==((JSON.parse(input.dataset.selectedClub||'{}').club_name)||'')){delete input.dataset.selectedClubId;delete input.dataset.selectedClub;}
    });
    input.addEventListener('focus',()=>{if(input.value.trim().length>=2)searchDirectory(input,kind);});
    input.addEventListener('keydown',e=>{if(e.key==='Escape')hide(input);});
  }
  async function populateCountries(input){
    if(input.dataset.abuCountry==='1')return; input.dataset.abuCountry='1';
    try{
      const d=await get(API.countries); const rows=d.countries||[];
      if(input.tagName==='SELECT'){
        const current=input.value;
        if(!input.options.length || input.options.length<=1){
          input.innerHTML='<option value="">Select country</option>';
          rows.forEach(c=>{const o=document.createElement('option');o.value=c.name;o.textContent=c.name; o.dataset.countryCode=c.code;input.appendChild(o);});
          if(current)input.value=current;
        }
      }else{
        const list=document.createElement('datalist'); list.id='abu-countries-'+Math.random().toString(36).slice(2);
        rows.forEach(c=>{const o=document.createElement('option');o.value=c.name;o.label=c.code;list.appendChild(o);});
        document.body.appendChild(list); input.setAttribute('list',list.id);
      }
      input.addEventListener('change',()=>loadRegionsForScope(input));
    }catch(_){}
  }
  async function loadRegionsForScope(countryInput){
    const scope=formScope(countryInput), fields=[...scope.querySelectorAll('input,select')];
    const countryValue=countryInput.value.trim();
    const countryMeta=(await get(API.countries)).countries?.find(x=>norm(x.name)===norm(countryValue)||norm(x.code)===norm(countryValue))||{};
    const code=countryMeta.code||'';
    if(!code)return;
    const regionLabel=norm(countryMeta.region_label||'');
    const subregionLabel=norm(countryMeta.subregion_label||'');
    const regionField=fields.find(x=>x!==countryInput&&regionLabel&&fieldText(x).includes(regionLabel))
      ||fields.find(x=>x!==countryInput&&isRegion(x));
    const subField=fields.find(x=>x!==countryInput&&x!==regionField&&subregionLabel&&fieldText(x).includes(subregionLabel))
      ||fields.find(x=>x!==countryInput&&x!==regionField&&isSubregion(x));
    if(regionField){
      try{
        const d=await get(API.regions(code)); const vals=d.regions||[];
        if(regionField.tagName==='SELECT'){
          const keep=regionField.value; regionField.innerHTML='<option value="">Select '+esc(d.region_label||'Region')+'</option>';
          vals.forEach(v=>{const o=document.createElement('option');o.value=v;o.textContent=v;regionField.appendChild(o);});
          if(vals.includes(keep))regionField.value=keep;
        }else{
          const dl=document.createElement('datalist');dl.id='abu-regions-'+Math.random().toString(36).slice(2);
          vals.forEach(v=>{const o=document.createElement('option');o.value=v;dl.appendChild(o);});
          document.body.appendChild(dl);regionField.setAttribute('list',dl.id);
        }
        regionField.addEventListener('change',async()=>{
          if(!subField||!regionField.value)return;
          try{
            const sd=await get(API.subregions(code,regionField.value));const subs=sd.subregions||[];
            if(subField.tagName==='SELECT'){
              const keep=subField.value;subField.innerHTML='<option value="">Select '+esc(sd.subregion_label||'District')+'</option>';
              subs.forEach(v=>{const o=document.createElement('option');o.value=v;o.textContent=v;subField.appendChild(o);});
              if(subs.includes(keep))subField.value=keep;
            }else{
              const dl=document.createElement('datalist');dl.id='abu-subregions-'+Math.random().toString(36).slice(2);
              subs.forEach(v=>{const o=document.createElement('option');o.value=v;dl.appendChild(o);});
              document.body.appendChild(dl);subField.setAttribute('list',dl.id);
            }
          }catch(_){}
        },{once:true});
      }catch(_){}
    }
  }
  function scan(root){
    if(!root||root.nodeType!==1&&root!==document)return;
    const fields=root.querySelectorAll?[...root.querySelectorAll('input,textarea,select')]:[];
    if(root.matches?.('input,textarea,select'))fields.unshift(root);
    fields.forEach(el=>{
      if(isVenue(el))attachDirectory(el,'venue');
      else if(isClub(el))attachDirectory(el,'club');
      if(isCountry(el))populateCountries(el);
    });
  }
  function start(){
    scan(document);
    new MutationObserver(records=>records.forEach(r=>r.addedNodes.forEach(n=>{if(n.nodeType===1)scan(n);}))).observe(document.documentElement,{childList:true,subtree:true});
    document.addEventListener('click',e=>{
      document.querySelectorAll('.abu-dir-panel:not([hidden])').forEach(p=>{
        const input=p._abuInput;
        if(e.target!==input && !p.contains(e.target))p.hidden=true;
      });
    });
    const reposition=()=>document.querySelectorAll('.abu-dir-panel:not([hidden])').forEach(p=>{if(p._abuInput)positionPanel(p._abuInput,p);});
    window.addEventListener('scroll',reposition,true);
    window.addEventListener('resize',reposition);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();