// @ts-nocheck
/**
 * EnejiStats — Club profile page.
 *
 * Moved from the inline script of templates/club-profile.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './club-profile.css';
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
          <p style="margin-top:0.75rem">Nigeria's trusted football data platform. Tracking talent with precision, integrity and reliability.</p>
        </div>
        <div class="footer-col"><h4>Quick Links</h4><ul>
          <li><a href="/">Home</a></li><li><a href="/browse">Browse</a></li>
          <li><a href="/leaderboard">Leaderboard</a></li><li><a href="/pricing">Pricing</a></li>
          <li><a href="/contact">Contact</a></li><li><a href="/register">Register</a></li>
        </ul></div>
        <div class="footer-col"><h4>For Users</h4><ul>
          <li><a href="/browse">Player Stats</a></li><li><a href="/browse?type=clubs">Club Stats</a></li>
          <li><a href="/register?role=dco">Become a Data Scout</a></li>
        </ul></div>
        <div class="footer-col"><h4>Connect</h4><ul>
          <li><a href="mailto:enejistats@gmail.com"><i class="fas fa-envelope" style="width:16px"/> enejistats@gmail.com</a></li>
        </ul></div>
      </div>
      <div class="footer-bottom">
        <span>© ${year} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a></span>
      </div>
    </footer>`;
  }

  function App(){
    const [club,setClub]=useState(null);
    const [loading,setLoading]=useState(true);
    const [error,setError]=useState(false);
    const [activeTab,setActiveTab]=useState('overview');
    const [squad,setSquad]=useState([]);
    const [matches,setMatches]=useState([]);
    const isLoggedIn=!!localStorage.getItem('enejistats_token');

    // Live: the club, its squad and its matches follow the server without a page reload.
    const live=useLiveVersion(['clubs','club_squads','players','matches','stat_submissions'],6000);
    const liveSeen=useRef(live);
    useEffect(()=>{
      const params=new URLSearchParams(window.location.search);
      const id=params.get('id')||(window.__CLUB__&&window.__CLUB__.id)||'';
      // A club page without a club id has nothing to show: report it instead of inventing a club.
      if(!id){setError(true);setLoading(false);return;}
      const background=liveSeen.current!==live;      // a live update reloads behind what is on screen
      liveSeen.current=live;
      const load=async()=>{
        if(!background)setLoading(true);
        try{
          const res=await fetch('/api/public/clubs/'+encodeURIComponent(id));
          if(!res.ok)throw new Error();
          const json=await res.json();
          setClub(json);
          const getJson=u=>fetch(u).then(r=>{if(!r.ok)throw new Error('HTTP '+r.status);return r.json();});
          const list=v=>Array.isArray(v)?v:(v&&Array.isArray(v.data)?v.data:[]);
          const [sq,mt]=await Promise.allSettled([
            getJson('/api/public/clubs/'+encodeURIComponent(id)+'/squad'),
            getJson('/api/public/clubs/'+encodeURIComponent(id)+'/matches'),
          ]);
          if(sq.status==='fulfilled')setSquad(list(sq.value));
          if(mt.status==='fulfilled')setMatches(list(mt.value));
        }catch(e){
          if(!background)setError(true);
        }finally{setLoading(false);}
      };
      load();
    },[live]);

    const fmtDate=d=>{try{return new Date(d).toLocaleDateString('en-NG',{day:'numeric',month:'short'});}catch(e){return d;}};

    if(loading)return html`<div><${Header}/>
      <div class="profile-hero"><div class="container hero-grid">
        <div class="skeleton" style="width:100px;height:100px;border-radius:12px"/>
        <div><div class="skeleton" style="width:220px;height:28px;margin-bottom:0.75rem"/>
          <div class="skeleton" style="width:300px;height:16px;margin-bottom:0.5rem"/>
          <div class="skeleton" style="width:250px;height:16px"/></div>
      </div></div>
      <${Footer}/></div>`;

    if(error)return html`<div><${Header}/>
      <div class="not-found container">
        <i class="fas fa-shield-slash"/>
        <h2>Club not found</h2>
        <p style="color:var(--muted);margin:0.75rem 0 1.5rem">This club profile does not exist or has been removed.</p>
        <a href="/browse?type=clubs" class="btn-sm-gold">Browse Clubs</a>
      </div>
      <${Footer}/></div>`;

    const c=club;
    const season=c.season||{};
    const W=season.wins||0,D=season.draws||0,L=season.losses||0,total=W+D+L||1;
    const winPct=Math.round(W/total*100);

    return html`<div>
      <${Header}/>

      <div class="profile-hero">
        <div class="container hero-grid">
          <div class="club-badge">
            ${c.badge_url||c.badge?html`<img src=${c.badge_url||c.badge} alt=${c.name} onError=${e=>e.target.style.display='none'}/>`:(c.name||'?')[0]}
          </div>
          <div class="club-info">
            <h1>
              ${c.name}
              ${c.verified&&html`<span class="verified-badge"><i class="fas fa-circle-check"/> Verified</span>`}
            </h1>
            <div class="hero-meta-row">
              <span><i class="fas fa-location-dot"/> ${[c.city,c.lga,c.state,c.country].filter((v,i,a)=>v&&a.indexOf(v)===i).join(', ')||'Location not provided'}</span>
              <span><i class="fas fa-layer-group"/> ${c.league||c.category||'—'}</span>
              ${c.founded&&html`<span><i class="fas fa-calendar"/> Est. ${c.founded}</span>`}
              ${c.coach&&html`<span><i class="fas fa-user-tie"/> ${c.coach}</span>`}
            </div>
            <div class="hero-stats-grid">
              <div class="hs"><div class="hs-val">${season.points||0}</div><div class="hs-label">Points</div></div>
              <div class="hs"><div class="hs-val">${W}</div><div class="hs-label">Wins</div></div>
              <div class="hs"><div class="hs-val">${D}</div><div class="hs-label">Draws</div></div>
              <div class="hs"><div class="hs-val">${L}</div><div class="hs-label">Losses</div></div>
              <div class="hs"><div class="hs-val">${winPct}%</div><div class="hs-label">Win Rate</div></div>
            </div>
            <div class="hero-actions">
              <a href="/browse?type=clubs" class="btn-sm-outline"><i class="fas fa-arrow-left"/> Back to Browse</a>
              <button class="btn-sm-gold" style="cursor:pointer;border:none;padding:0.45rem 1rem;border-radius:6px;font-weight:700;font-size:0.82rem;display:inline-flex;align-items:center;gap:0.4rem" onClick=${()=>window.openShareModal({type:"club",name:c.name,sub:(c.league||c.category||"")+" · "+(c.city||"")+(c.state?", "+c.state:""),photo:c.badge_url||c.badge||null,verified:!!c.verified,rating:null,initials:(c.name||"?")[0].toUpperCase(),stats:[{val:W,label:"Wins"},{val:D,label:"Draws"},{val:L,label:"Losses"},{val:season.points||0,label:"Points"}]})}><i class="fas fa-share-nodes"/> Share Profile</button>
            </div>
          </div>
        </div>
      </div>

      <div class="content-wrap">
        <div class="container content-grid">
          <!-- SIDEBAR -->
          <div>
            <div class="info-card">
              <div class="card-head"><i class="fas fa-shield-halved"/> Club Info</div>
              <div class="info-rows">
                ${[
                  ['City',c.city||'—'],['State',c.state||'—'],['League',c.league||'—'],
                  ['Category',c.category||'—'],['Founded',c.founded||'—'],
                  ['Head Coach',c.coach||'—'],['Stadium Capacity',c.capacity?c.capacity.toLocaleString():'—'],
                  ['Club Colours',c.colours||'—'],
                ].map(([l,v])=>html`<div class="info-row"><span class="info-row-label">${l}</span><span class="info-row-val">${v}</span></div>`)}
              </div>
            </div>

            <div class="info-card">
              <div class="card-head"><i class="fas fa-chart-bar"/> Season Record</div>
              <div class="info-rows">
                <div class="info-row"><span class="info-row-label">Goals For</span><span class="info-row-val" style="color:var(--success)">${season.goals_for||0}</span></div>
                <div class="info-row"><span class="info-row-label">Goals Against</span><span class="info-row-val" style="color:var(--danger)">${season.goals_against||0}</span></div>
                <div class="info-row"><span class="info-row-label">Goal Difference</span><span class="info-row-val">+${(season.goals_for||0)-(season.goals_against||0)}</span></div>
                <div class="info-row"><span class="info-row-label">Clean Sheets</span><span class="info-row-val">${season.clean_sheets||0}</span></div>
                <div class="info-row"><span class="info-row-label">Matches Played</span><span class="info-row-val">${season.matches||0}</span></div>
              </div>
            </div>
          </div>

          <!-- MAIN -->
          <div>
            <div class="tabs-bar">
              ${[['overview','Overview','fa-chart-line'],['squad','Squad','fa-users'],['matches','Matches','fa-futbol']].map(([id,label,icon])=>html`
                <button key=${id} class=${'tab-btn'+(activeTab===id?' active':'')} onClick=${()=>setActiveTab(id)}>
                  <i class=${'fas '+icon}/> ${label}
                </button>`)}
            </div>

            ${activeTab==='overview'&&html`<div>
              <div class="stat-grid">
                ${[
                  ['Goals For',season.goals_for||0],['Goals Against',season.goals_against||0],
                  ['Clean Sheets',season.clean_sheets||0],['Win Rate',winPct+'%'],
                ].map(([l,v])=>html`<div class="stat-card"><div class="stat-val">${v}</div><div class="stat-label">${l}</div></div>`)}
              </div>
              <div class="info-card">
                <div class="card-head"><i class="fas fa-trophy"/> Form Guide</div>
                <div style="padding:1.25rem;display:flex;gap:0.4rem;flex-wrap:wrap">
                  ${matches.slice(0,10).map((m,i)=>{
                    const cls=m.result==='W'?'result-w':m.result==='L'?'result-l':'result-d';
                    return html`<span key=${i} class=${'result-badge '+cls} title=${m.opponent+' '+m.score}>${m.result}</span>`;
                  })}
                </div>
              </div>
            </div>`}

            ${activeTab==='squad'&&html`<div>
              ${squad.length===0?html`<div style="text-align:center;padding:3rem;color:var(--muted)"><i class="fas fa-users" style="font-size:2.5rem;margin-bottom:1rem;display:block"/>No squad data available.</div>`:
              html`<div class="squad-grid">
                ${squad.map(player=>html`<div key=${player.id} class="squad-card" onClick=${()=>window.location.href='/players/'+encodeURIComponent(player.id)}>
                  <div class="squad-avatar">
                    ${player.photo_url?html`<img src=${player.photo_url} alt=${player.name} onError=${e=>e.target.style.display='none'}/>`:(player.name||'?')[0]}
                  </div>
                  <div class="squad-no">#${player.number||'—'}</div>
                  <div class="squad-name">${player.name}</div>
                  <div class="squad-pos">${player.position||'—'}</div>
                </div>`)}
              </div>`}
              ${!isLoggedIn&&html`<div class="paywall-card">
                <h3><i class="fas fa-lock" style="color:var(--gold)"/> Full Squad Details Locked</h3>
                <p>Register free to view full squad stats, contact information, and more.</p>
                <a href="/register" class="btn-sm-gold">Get Started Free</a>
              </div>`}
            </div>`}

            ${activeTab==='matches'&&html`<div>
              <div class="match-table-wrap">
                <table class="match-table">
                  <thead><tr><th>Date</th><th>Opponent</th><th>H/A</th><th>Comp.</th><th>Result</th><th>Score</th></tr></thead>
                  <tbody>
                    ${matches.length===0?html`<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem">No match history available.</td></tr>`:
                    matches.map(m=>{
                      const cls=m.result==='W'?'result-w':m.result==='L'?'result-l':'result-d';
                      return html`<tr key=${m.id}>
                        <td style="white-space:nowrap;color:var(--muted)">${fmtDate(m.date)}</td>
                        <td><strong>${m.opponent||'—'}</strong></td>
                        <td style="color:var(--muted);font-size:0.8rem">${m.location||'—'}</td>
                        <td style="color:var(--muted);font-size:0.8rem">${m.competition||'—'}</td>
                        <td><span class=${'result-badge '+cls}>${m.result||'?'}</span></td>
                        <td style="font-weight:700">${m.score||'—'}</td>
                      </tr>`;
                    })}
                  </tbody>
                </table>
              </div>
              ${!isLoggedIn&&html`<div class="paywall-card">
                <h3><i class="fas fa-lock" style="color:var(--gold)"/> Full Match Stats Locked</h3>
                <p>Sign in to view detailed match reports, player ratings per game, and more.</p>
                <a href="/register" class="btn-sm-gold">Get Started Free</a>
              </div>`}
            </div>`}
          </div>
        </div>
      </div>
      <${Footer}/>
    </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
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

  function drawCard(canvas,data,imgEl){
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

    /* Logo top-right */
    c.save();
    var lx=W-10;
    c.textBaseline='alphabetic';c.textAlign='right';
    /* Ball */
    var bx=W-54,by=19;
    var ballGrad=c.createRadialGradient(bx+1,by-1,0.5,bx,by,6);
    ballGrad.addColorStop(0,'#1a4fa0');ballGrad.addColorStop(1,'#f5b800');
    c.fillStyle=ballGrad;c.beginPath();c.arc(bx,by,5,0,Math.PI*2);c.fill();
    /* Text */
    c.font='bold 14px Arial';
    c.fillStyle='#fff';c.fillText('Ene',W-66,32);
    c.fillStyle='#fff';c.fillText('ȷı',W-44,32);
    c.fillStyle='#f5b800';c.fillText('Stats',W-8,32);
    c.restore();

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

    /* Rating badge */
    if(data.rating!=null){
      var rbx=rx+stats.length*(bw+gap);
      c.fillStyle='#004aad';
      roundRect(c,rbx,sy2,bw,bh,7);c.fill();
      c.strokeStyle='#f5b800';c.lineWidth=1.5;
      roundRect(c,rbx,sy2,bw,bh,7);c.stroke();
      c.fillStyle='#f5b800';c.font='bold 19px Arial';c.textAlign='center';
      c.fillText(typeof data.rating==='number'?data.rating.toFixed(1):String(data.rating),rbx+bw/2,sy2+28);
      c.fillStyle='rgba(255,255,255,0.6)';c.font='9px Arial';
      c.fillText('Rating',rbx+bw/2,sy2+41);
    }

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

    /* Draw card */
    if(data.photo){
      var img=new Image();img.crossOrigin='anonymous';
      img.onload=function(){drawCard(canvas,data,img);};
      img.onerror=function(){drawCard(canvas,data,null);};
      img.src=data.photo;
    } else {drawCard(canvas,data,null);}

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
