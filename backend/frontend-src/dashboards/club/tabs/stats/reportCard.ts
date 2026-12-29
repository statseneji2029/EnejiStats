// @ts-nocheck — ported from the original EnejiStats club stats tab; logic preserved line for line.
/** Club report card — renders the branded performance report PNG (season summary, season totals or one match) for sharing or download. */
import { SCHEMA, COMPARE, PCT_KEYS, n, fmt, fmtDate, dateOf, statsFor, periodStatsFor, homeName, awayName, homeScore, awayScore } from './engine';

function roundRect(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}

/** `view` 'summary' with `mode` 'summary' | 'totals', or view 'detailed' with the selected match in `current`. */
export const createReportPng = async ({ view, mode, summaryCards, totals, current, clubName }) => {
    /* Render the currently selected club/season/match view using the supplied report's
       visual language. The source template is installed at the requested backend path;
       its example statistics are deliberately not reused as live data. */
    const W=1055, pad=31, rowH=28, sectionH=31;
    const canvas=document.createElement('canvas'), c=canvas.getContext('2d');
    let sections=[];
    if(view==='summary'&&mode==='summary'){
      sections=[{title:'CLUB SUMMARY',rows:summaryCards.map(([label,value])=>[label,String(value)])}];
    }else if(view==='summary'){
      sections=SCHEMA.map(g=>({title:g.title,rows:g.fields.filter(([k])=>totals[k]!=null).map(([k,l])=>[l,fmt(totals[k])+(PCT_KEYS.includes(k)?'%':'')])})).filter(g=>g.rows.length);
    }else if(current){
      const hs=statsFor(current,'home'),as=statsFor(current,'away');
      sections=[{title:'MATCH STATISTICS',rows:COMPARE.filter(([k])=>n(hs[k])!==null||n(as[k])!==null).map(([k,label,unit])=>[label,`${fmt(n(hs[k])===null?0:n(hs[k]))}${unit}     |     ${fmt(n(as[k])===null?0:n(as[k]))}${unit}`])}];
      ['first_half','second_half'].forEach(period=>{
        const h=periodStatsFor(current,'home',period),a=periodStatsFor(current,'away',period);
        const rows=COMPARE.filter(([k])=>n(h[k])!==null||n(a[k])!==null).map(([k,label,unit])=>[label,`${fmt(n(h[k])===null?0:n(h[k]))}${unit}     |     ${fmt(n(a[k])===null?0:n(a[k]))}${unit}`]);
        if(rows.length)sections.push({title:period==='first_half'?'FIRST HALF':'SECOND HALF',rows});
      });
    }
    sections=sections.filter(x=>x.rows.length);
    const matchTitle=current?`${homeName(current)}  ${homeScore(current)??'—'}  –  ${awayScore(current)??'—'}  ${awayName(current)}`:(clubName||'Club');
    const matchMeta=current?[
      current.league||current.league_name||'',
      current.competition||'',
      [fmtDate(dateOf(current)),current.time||current.match_time||''].filter(Boolean).join(' | '),
      current.status||current.match_status||''
    ]:[];
    const totalHeight=(current?250:170)+sections.reduce((h,g)=>h+sectionH+g.rows.length*rowH+14,0)+64;
    canvas.width=W;canvas.height=Math.max(620,totalHeight);
    c.fillStyle='#fff';c.fillRect(0,0,W,canvas.height);
    let brandedTemplate=null;
    try{brandedTemplate=new Image();brandedTemplate.src='/static/images/performance-report-template.png';await new Promise((resolve,reject)=>{brandedTemplate.onload=resolve;brandedTemplate.onerror=reject});}catch(_){brandedTemplate=null}
    if(brandedTemplate){
      /* Reuse only the branded masthead/footer artwork, never the sample match data. */
      c.drawImage(brandedTemplate,0,0,W,81,0,0,W,81);
    }else{
      c.fillStyle='#06164f';c.fillRect(0,0,W,82);c.fillStyle='#f7b900';c.fillRect(0,79,W,3);
      c.textAlign='center';c.fillStyle='#fff';c.font='900 38px Arial';c.fillText('Eneji',W/2-54,39);
      c.fillStyle='#ffbd00';c.fillText('Stats',W/2+55,39);
      c.fillStyle='#dce6ff';c.font='15px Arial';c.fillText('Tracking performance with precision, integrity and reliability',W/2,65);
    }
    let y;
    if(current){
      matchMeta.forEach((value,i)=>{
        if(!value)return;
        const yy=103+i*25;
        if(i===1||i===3){c.fillStyle='#06164f';roundRect(c,W/2-165,yy-16,330,21,7);c.fill();c.fillStyle=i===1?'#fff':'#ffbd00'}
        else c.fillStyle='#06164f';
        c.textAlign='center';c.font='900 14px Arial';c.fillText(String(value).slice(0,70),W/2,yy);
      });
      c.fillStyle='#06164f';c.font='bold 23px Arial';c.fillText(matchTitle,W/2,222);
      y=250;
    }else{
      c.fillStyle='#06164f';c.font='bold 23px Arial';c.fillText(matchTitle,W/2,125);
      y=165;
    }
    sections.forEach((group,gi)=>{
      c.fillStyle='#06164f';roundRect(c,pad,y,W-pad*2,sectionH,9);c.fill();
      c.textAlign='left';c.fillStyle='#fff';c.font='900 15px Arial';c.fillText(group.title,pad+17,y+21);
      y+=sectionH;
      group.rows.forEach((r,i)=>{
        c.fillStyle=i%2?'#f2f5fc':'#fff';c.fillRect(pad,y,W-pad*2,rowH);
        c.strokeStyle='#cbd5e8';c.lineWidth=1;c.beginPath();c.moveTo(pad,y+rowH);c.lineTo(W-pad,y+rowH);c.stroke();
        c.textAlign='left';c.fillStyle='#06164f';c.font='bold 14px Arial';c.fillText(String(r[0]).slice(0,52),pad+15,y+19);
        c.textAlign='right';c.fillText(String(r[1]??'—').slice(0,64),W-pad-15,y+19);y+=rowH;
      });
      y+=14;
    });
    if(brandedTemplate){
      c.drawImage(brandedTemplate,0,1057,W,81,0,canvas.height-56,W,56);
    }else{
      c.fillStyle='#06164f';c.fillRect(0,canvas.height-53,W,53);
      c.fillStyle='#ffbd00';c.fillRect(0,canvas.height-56,W,3);
      c.textAlign='left';c.fillStyle='#fff';c.font='bold 17px Arial';c.fillText('EnejiStats',pad,canvas.height-23);
      c.textAlign='right';c.fillStyle='#dce6ff';c.font='12px Arial';c.fillText('Match Performance Report  •  '+new Date().toLocaleDateString(),W-pad,canvas.height-23);
    }
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw new Error('Unable to create report image');
    if(!blob)throw new Error('Unable to create report image');
    const safe=String(clubName||'club').trim().replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').toLowerCase()||'club';
    return new File([blob],`${safe}-enejistats-performance-report.png`,{type:'image/png'});
};

export const downloadReportPng = (file) => {
  const url=URL.createObjectURL(file),a=document.createElement('a');a.download=file.name;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
};

/** Opens the device share sheet when it can share files; otherwise saves the image. */
export const shareReportPng = async (file, title = 'EnejiStats Performance Report') => {
  if(navigator.share&&navigator.canShare?.({files:[file]})){await navigator.share({files:[file],title});return 'shared'}
  downloadReportPng(file);
  return 'downloaded';
};
