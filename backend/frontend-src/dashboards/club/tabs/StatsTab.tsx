// @ts-nocheck — composes the ported club stats engine (tabs/stats/*); calculations preserved line for line.
/**
 * StatsTab — season summary, season totals by category and match-by-match
 * home/away comparison (with half and time-band breakdowns), a printable
 * branded A4 report with selectable match pages, and the shareable report PNG.
 *
 * Club, matches and season figures come from the shared dashboard store, so
 * they stay in step with the other tabs and refresh with its 30-second polling.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import EmptyState from '../components/EmptyState';
import { PrintFooter, PrintHeader } from '../components/PrintFrame';
import { clubName as nameOfClub, clubUid, copyText } from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import {
  SCHEMA, COMPARE, AVG_KEYS, PCT_KEYS, n, fmt, fmtDate, dateOf, canonicalMetricObject, statsFor, periodStatsFor, timeBandRows,
  homeName, awayName, homeScore, awayScore,
} from './stats/engine';
import { createReportPng, downloadReportPng, shareReportPng } from './stats/reportCard';
import './stats/stats.css';

const matchKeyOf = (m, index) => `${m?.match_id || m?._id || m?.id || 'match'}::${index}`;

/** One match: scoreline, meta, home/away comparison bars, half and time-band breakdowns. */
function MatchPanel({ match: current }) {
  if(!current)return null;
  const hs=statsFor(current,'home'),as=statsFor(current,'away');
  const has=COMPARE.some(([k])=>n(hs[k])!==null||n(as[k])!==null);
  const d=dateOf(current);
  return (<article class="match-panel">
    <div class="match-head">
      <div class="teams"><div class="team">{homeName(current)}</div><div class="score">{homeScore(current)??'—'} – {awayScore(current)??'—'}</div><div class="team">{awayName(current)}</div></div>
      <div class="meta">
        {d?(<span><i class="fa-regular fa-calendar" aria-hidden="true"></i> {fmtDate(d)}</span>):null}
        {current.time||current.match_time?(<span><i class="fa-regular fa-clock" aria-hidden="true"></i> {current.time||current.match_time}</span>):null}
        {current.competition?(<span><i class="fa-solid fa-trophy" aria-hidden="true"></i> {current.competition}</span>):null}
        {/* Club performance score: the average of its players' scores, published only for a fully tracked match (11 players per team). */}
        {Number(current.club_performance_score)>0
          ?(<span title="Average performance score of your players who took part"><i class="fa-solid fa-gauge-high" aria-hidden="true"></i> Club performance {Number(current.club_performance_score).toFixed(1)}/10{Number(current.opponent_performance_score)>0?` · opponent ${Number(current.opponent_performance_score).toFixed(1)}/10`:''}</span>)
          :current.performance_score_status==='withheld'
            ?(<span title={current.performance_score_note||''}><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Performance score not published — {Number(current.performance_coverage?.tracked_players)||0} of 22 players tracked</span>)
            :null}
        {current.venue||current.venue_address?(<span><i class="fa-solid fa-location-dot" aria-hidden="true"></i> {current.venue||current.venue_address}</span>):null}
        {current.attendance?(<span><i class="fa-solid fa-users" aria-hidden="true"></i> {Number(current.attendance).toLocaleString()} attendance</span>):null}
      </div>
    </div>
    <div class="card-title"><span><i class="fa-solid fa-chart-column" aria-hidden="true"></i> Match Statistics</span></div>
    {has?COMPARE.filter(([k])=>n(hs[k])!==null||n(as[k])!==null).map(([k,label,unit])=>{
      const hv=n(hs[k]),av=n(as[k]),total=(hv||0)+(av||0),hp=total?((hv||0)/total*100):50,ap=total?((av||0)/total*100):50;
      return (<div class="compare-row" key={k}><div class="compare-label"><b>{fmt(hv===null?0:hv)+unit}</b><span>{label}</span><b>{fmt(av===null?0:av)+unit}</b></div><div class="bar"><span style={{width:hp+'%'}}></span><span style={{width:ap+'%'}}></span></div></div>);
    }):(<div class="empty">No recorded home/away statistics are attached to this match.</div>)}
    {['first_half','second_half'].map((period)=>{
      const ph=periodStatsFor(current,'home',period),pa=periodStatsFor(current,'away',period);
      const rows=COMPARE.filter(([k])=>n(ph[k])!==null||n(pa[k])!==null);
      return rows.length?(<section key={period} style="margin-top:14px;"><div class="card-title"><span><i class="fa-solid fa-clock" aria-hidden="true"></i> {period==='first_half'?'First Half':'Second Half'}</span></div>{rows.map(([k,label,unit])=>(<div class="compare-row" key={period+'-'+k}><div class="compare-label"><b>{fmt(n(ph[k])===null?0:n(ph[k]))+unit}</b><span>{label}</span><b>{fmt(n(pa[k])===null?0:n(pa[k]))+unit}</b></div></div>))}</section>):null;
    })}
    {(()=>{const hb=timeBandRows(current,'home'),ab=timeBandRows(current,'away');const bands=[...new Set([...hb.map(x=>x.label),...ab.map(x=>x.label)])];return bands.length?(<section style="margin-top:14px;"><div class="card-title"><span><i class="fa-solid fa-stopwatch" aria-hidden="true"></i> Time-band breakdown</span></div>{bands.map(label=>{const h=hb.find(x=>x.label===label)?.values||{},a=ab.find(x=>x.label===label)?.values||{};const keys=[...new Set([...Object.keys(h),...Object.keys(a)])].filter(k=>n(h[k])!==null||n(a[k])!==null);return (<div key={label} style="margin-bottom:8px;"><b>{label}</b>{keys.map(k=>(<div class="compare-row" key={k}><div class="compare-label"><b>{fmt(n(h[k])===null?0:n(h[k]))}</b><span>{k.replace(/_/g,' ')}</span><b>{fmt(n(a[k])===null?0:n(a[k]))}</b></div></div>))}</div>)})}</section>):null})()}
  </article>);
}

export default function StatsTab({ active }: { active: boolean }) {
  const { data, uid, toast, reload, failed, requestedSubTab } = useDashboard();
  const club=data.club||{},matches=data.matches,summary=data.summaryStats||{},season=data.seasonStats||{};
  const clubId=clubUid(club)||uid,apiId=uid,clubName=nameOfClub(data.club);
  const [view,setView]=useState('summary'),[mode,setMode]=useState('summary'),[search,setSearch]=useState(''),[idx,setIdx]=useState(0);
  const [refreshing,setRefreshing]=useState(false),[updated,setUpdated]=useState(()=>new Date());
  const [printOrder,setPrintOrder]=useState([]);
  const [busyPng,setBusyPng]=useState(false);
  const rootRef=useRef(null);

  useEffect(()=>{ if(active&&requestedSubTab==='detailed')setView('detailed'); },[active,requestedSubTab]);
  useEffect(()=>{ setUpdated(new Date()); },[matches,summary,season]);

  const onRefresh=async()=>{
    setRefreshing(true);
    const bad=await reload(['matches','summary','tokens']);
    setRefreshing(false);
    if(bad.length)toast('The latest statistics could not be loaded.','error');
  };

  const filtered=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return matches.filter(m=>!q||[m.home_team,m.homeTeam,m.away_team,m.awayTeam,m.competition,m.venue,m.venue_address].some(x=>String(x||'').toLowerCase().includes(q)));
  },[matches,search]);
  useEffect(()=>setIdx(0),[search,view]);
  const safeIdx=Math.min(idx,Math.max(0,filtered.length-1));
  const current=filtered[safeIdx]||null;

  const ownSide=m=>{
    const resolved=String(m?.club_side||m?.clubSide||'').toLowerCase();
    if(resolved==='home'||resolved==='away')return resolved;
    const own=[club.club_id,club.id,club._id,clubId,apiId].filter(Boolean).map(String);
    for(const side of ['home','away']){
      const ids=[m?.[side+'_club_id'],m?.[side+'_team_id'],m?.[side+'ClubId'],m?.[side+'TeamId']].filter(Boolean).map(String);
      if(own.some(x=>ids.includes(x)))return side;
    }
    const name=String(clubName||'').toLowerCase();
    if(name)for(const side of ['home','away'])if(String(m?.[side+'_team']||m?.[side+'Team']||'').toLowerCase()===name)return side;
    return null;
  };

  const totals=useMemo(()=>{
    const backend=canonicalMetricObject(season),sums={},counts={};
    matches.forEach(m=>{const side=ownSide(m);if(!side)return;const st=statsFor(m,side);SCHEMA.forEach(group=>group.fields.forEach(([key])=>{const value=n(st[key]);if(value!==null){sums[key]=(sums[key]||0)+value;counts[key]=(counts[key]||0)+1}}))});
    const out={};
    SCHEMA.forEach(group=>group.fields.forEach(([key])=>{
      if(n(backend[key])!==null)out[key]=n(backend[key]);
      else if(counts[key])out[key]=AVG_KEYS.includes(key)?Math.round(sums[key]/counts[key]*10)/10:Math.round(sums[key]*100)/100;
    }));
    return out;
  },[matches,club,clubName,season]);

  const summaryCards=useMemo(()=>{
    let derivedPlayed=0,derivedWins=0,derivedDraws=0,derivedLosses=0,derivedGF=0,derivedGA=0,derivedCS=0;const possessions=[];
    matches.forEach(m=>{
      const side=ownSide(m),hs=n(homeScore(m)),as=n(awayScore(m));
      if(side&&hs!==null&&as!==null){const gf=side==='home'?hs:as,ga=side==='home'?as:hs;derivedPlayed++;derivedGF+=gf;derivedGA+=ga;if(gf>ga)derivedWins++;else if(gf===ga)derivedDraws++;else derivedLosses++;if(ga===0)derivedCS++;const possession=n(statsFor(m,side).possession);if(possession!==null)possessions.push(possession)}
      else{const result=String(m.result||'').toUpperCase();if(['W','WIN','D','DRAW','L','LOSS'].includes(result)){derivedPlayed++;if(['W','WIN'].includes(result))derivedWins++;else if(['D','DRAW'].includes(result))derivedDraws++;else derivedLosses++}}
    });
    const value=(...items)=>{for(const item of items){const parsed=n(item);if(parsed!==null)return parsed}return '—'};
    const played=value(summary.matches_played,summary.matchesPlayed,derivedPlayed||matches.length);
    const wins=value(summary.wins,derivedWins),draws=value(summary.draws,derivedDraws),losses=value(summary.losses,derivedLosses);
    const playedNum=n(played),winsNum=n(wins),drawsNum=n(draws);
    const points=value(summary.points,summary.points_earned,playedNum!==null&&winsNum!==null&&drawsNum!==null?winsNum*3+drawsNum:null);
    const possession=value(summary.avgPossession,summary.avg_possession,season.possession_avg,season.possession,possessions.length?possessions.reduce((a,b)=>a+b,0)/possessions.length:null);
    return [
      ['Played',played],['Wins',wins],['Draws',draws],['Losses',losses],['Points',points],
      ['Win Rate',playedNum?((winsNum/playedNum)*100).toFixed(1)+'%':'—'],
      ['Goals For',value(summary.goals_for,summary.goalsFor,season.goals_for,derivedPlayed?derivedGF:null)],
      ['Goals Against',value(summary.goals_against,summary.goalsAgainst,season.goals_against,derivedPlayed?derivedGA:null)],
      ['Clean Sheets',value(summary.clean_sheets,summary.cleanSheets,season.clean_sheets,derivedPlayed?derivedCS:null)],
      ['Avg Possession',possession==='—'?'—':fmt(possession)+'%']
    ];
  },[matches,club,clubName,summary,season]);

  /* ── Print: every match the club ticks gets its own page, in the order it was ticked ── */
  const printEntries=useMemo(()=>filtered.map((match,index)=>({match,index,key:matchKeyOf(match,index)})),[filtered]);
  const printMatches=useMemo(()=>printOrder.map(key=>printEntries.find(e=>e.key===key)).filter(Boolean).map(e=>e.match),[printOrder,printEntries]);
  useEffect(()=>{
    const keys=printEntries.map(e=>e.key);
    setPrintOrder(previous=>{
      if(previous.length===0&&keys.length>0)return keys;
      const kept=previous.filter(key=>keys.includes(key));
      return [...kept,...keys.filter(key=>!kept.includes(key)&&!previous.includes(key))];
    });
  },[printEntries]);
  const togglePrint=(key,checked)=>setPrintOrder(previous=>checked?[...previous.filter(v=>v!==key),key]:previous.filter(v=>v!==key));
  const printSelected=()=>{
    if(view==='detailed'&&printMatches.length===0){toast('Select at least one match page to print.','warning',3000);return}
    window.print();
  };
  const printAll=()=>{setPrintOrder(printEntries.map(e=>e.key));window.setTimeout(()=>window.print(),0)};

  /* ── Share / download ── */
  const copyProfileLink=()=>{
    if(!clubId){toast('Club ID not available yet','error',2500);return}
    const url=`${window.location.origin}/clubs/${encodeURIComponent(clubId)}`;
    copyText(url).then(ok=>toast(ok?'Club profile link copied! Share it with players, scouts and other clubs.':`Copy this link: ${url}`,ok?'success':'info',ok?3000:12000));
  };
  const reportFile=()=>{
    if(view==='detailed'&&!current)throw new Error('Select a match before creating a report image.');
    return createReportPng({view,mode,summaryCards,totals,current,clubName});
  };
  const sharePng=async()=>{
    if(busyPng)return;
    setBusyPng(true);
    try{
      const result=await shareReportPng(await reportFile(),`${clubName} — EnejiStats Performance Report`);
      toast(result==='shared'?'Report PNG opened in the share sheet.':'Report PNG saved. You can now post it to social media.','success',4500);
    }catch(error){ if(error?.name!=='AbortError')toast(error?.message||'Unable to create the report PNG.','error',4500); }
    finally{setBusyPng(false)}
  };
  const savePng=async()=>{
    if(busyPng)return;
    setBusyPng(true);
    try{ downloadReportPng(await reportFile()); toast('Report PNG saved to your device.','success',3500); }
    catch(error){ toast(error?.message||'Unable to save the report PNG.','error',4500); }
    finally{setBusyPng(false)}
  };

  const summaryGrid=(<div class="grid">{summaryCards.map(([label,value])=>(<div class="stat" key={label}><div class="value">{value??'—'}</div><div class="label">{label}</div></div>))}</div>);
  const totalsGrid=(<><div class="schema">{SCHEMA.map(g=>{const rows=g.fields.filter(([k])=>totals[k]!=null);return rows.length?(<section class="schema-card" key={g.id}><div class="schema-head">{g.title}</div><div class="schema-body">{rows.map(([k,label])=>(<div class="metric" key={k}><span>{label}</span><b>{fmt(totals[k])}{PCT_KEYS.includes(k)?'%':''}</b></div>))}</div></section>):null})}</div>
    {!Object.keys(totals).length?(<div class="empty"><i class="fa-solid fa-chart-simple" aria-hidden="true"></i>No season metric data has been recorded yet.</div>):null}</>);
  const loadFailed=failed.includes('matches')||failed.includes('summary');

  return (
    <div class="cd-root" ref={rootRef} data-print-area data-print-mode={view==='detailed'?'detail':'summary'}>
      <div class="status no-print">
        <span class="pill live">● LIVE CLUB DATA</span>
        {refreshing?(<span class="pill">Refreshing…</span>):null}
        {updated?(<span class="pill">Updated {updated.toLocaleTimeString()}</span>):null}
        <div class="actions">
          <button type="button" class="btn primary" onClick={printSelected}><i class="fa-solid fa-print" aria-hidden="true"></i> Print Stats</button>
          <button type="button" class="btn" onClick={copyProfileLink}><i class="fa-solid fa-link" aria-hidden="true"></i> Copy Link</button>
          <button type="button" class="btn" onClick={sharePng} disabled={busyPng}><i class="fa-solid fa-share-nodes" aria-hidden="true"></i> Share PNG</button>
          <button type="button" class="btn" onClick={savePng} disabled={busyPng}><i class="fa-solid fa-image" aria-hidden="true"></i> Download PNG</button>
          <button type="button" class="btn" onClick={onRefresh} disabled={refreshing}><i class={'fa-solid fa-rotate'+(refreshing?' fa-spin':'')} aria-hidden="true"></i> Refresh</button>
        </div>
      </div>
      <nav class="tabs no-print" aria-label="Statistics views">
        <button type="button" class={'tab '+(view==='summary'?'active':'')} aria-pressed={view==='summary'} onClick={()=>setView('summary')}><i class="fa-solid fa-chart-pie" aria-hidden="true"></i> Summary</button>
        <button type="button" class={'tab '+(view==='detailed'?'active':'')} aria-pressed={view==='detailed'} onClick={()=>setView('detailed')}><i class="fa-solid fa-table" aria-hidden="true"></i> Detailed Match Stats</button>
      </nav>

      {loadFailed&&!matches.length?(<section class="card no-print"><EmptyState tone="error" title="Club statistics could not be loaded" hint="Check your connection and try again." onRetry={onRefresh} /></section>):null}

      <PrintHeader title={view==='detailed'?'Match Statistics Report':'Season Statistics Report'} />

      {view==='summary'?(<>
        <section class="card screen-only">
          <div class="card-title"><span><i class="fa-solid fa-chart-column" aria-hidden="true"></i> Club Performance</span>
            <div class="metric-toggle"><span>{mode==='summary'?'Summary':'Season Totals'}</span>
              <button type="button" class="btn" onClick={()=>setMode(mode==='summary'?'totals':'summary')}><i class="fa-solid fa-repeat" aria-hidden="true"></i> Show {mode==='summary'?'Season Totals':'Summary'}</button></div></div>
          {mode==='summary'?summaryGrid:totalsGrid}
        </section>
        {/* The printed report always carries both the summary and the season totals. */}
        <section class="card print-only"><div class="card-title"><span><i class="fa-solid fa-chart-column" aria-hidden="true"></i> Club Performance — Summary</span></div>{summaryGrid}</section>
        <section class="card print-only"><div class="card-title"><span><i class="fa-solid fa-layer-group" aria-hidden="true"></i> Season Totals</span></div>{totalsGrid}</section>
      </>)
      :(<>
        <section class="card screen-only">
          <div class="card-title"><span><i class="fa-solid fa-table" aria-hidden="true"></i> Detailed Match Stats</span><span>{filtered.length} match{filtered.length===1?'':'es'}</span></div>
          <input class="search" type="search" aria-label="Search matches" value={search} onInput={e=>setSearch(e.currentTarget.value)} placeholder="Search opponent, competition or venue…"/>
          {!filtered.length
            ?(<div class="empty"><i class="fa-solid fa-futbol" aria-hidden="true"></i>No detailed match stats available{search?' for this search':' yet'}.</div>)
            :(<>
              <div class="print-selection-panel">
                <div class="print-selection-head">
                  <span class="print-selection-title"><i class="fa-solid fa-print" aria-hidden="true"></i> Select detailed print pages</span>
                  <span class="print-selection-count">{printMatches.length} of {printEntries.length} selected</span>
                </div>
                <div class="print-selection-hint">Clear the selection, then check pages in the order you want them printed.</div>
                <div class="print-selection-actions">
                  <button type="button" class="btn primary" onClick={printAll}><i class="fa-solid fa-print" aria-hidden="true"></i> Print all pages</button>
                  <button type="button" class="btn" onClick={()=>setPrintOrder([])} disabled={printMatches.length===0}>Clear selection</button>
                  <button type="button" class="btn" onClick={printSelected} disabled={printMatches.length===0}>Print selected</button>
                </div>
                <div class="print-selection-list">
                  {printEntries.map(entry=>(<label key={entry.key} class="print-selection-item">
                    <input type="checkbox" checked={printOrder.includes(entry.key)} onChange={event=>togglePrint(entry.key,event.currentTarget.checked)} />
                    <span><span class="print-selection-page">Match {entry.index+1}</span>{homeName(entry.match)} {homeScore(entry.match)??'—'} vs {awayScore(entry.match)??'—'} {awayName(entry.match)}<br />{fmtDate(dateOf(entry.match))}</span>
                  </label>))}
                </div>
              </div>
              <div class="navigator">
                <button type="button" class="btn" onClick={()=>setIdx(x=>Math.max(0,x-1))} disabled={safeIdx<=0}><i class="fa-solid fa-chevron-left" aria-hidden="true"></i> Previous match</button>
                <div><strong>Match {safeIdx+1} of {filtered.length}</strong><small>{current?.competition||'Match details'}{dateOf(current)?' · '+fmtDate(dateOf(current)):''}</small></div>
                <button type="button" class="btn" onClick={()=>setIdx(x=>Math.min(filtered.length-1,x+1))} disabled={safeIdx>=filtered.length-1}>Next match <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
              </div>
              <MatchPanel match={current} /></>)}
        </section>
        <div class="print-only">
          {printMatches.map((m,i)=>(<section key={matchKeyOf(m,i)} class="card print-page"><MatchPanel match={m} /></section>))}
        </div>
      </>)}

      <PrintFooter />
    </div>
  );
}
