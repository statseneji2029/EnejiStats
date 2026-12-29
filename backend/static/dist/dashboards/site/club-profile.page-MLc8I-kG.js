import{h as z,p as O,a as V}from"./htm.module-ColuG08O.js";import{u as J}from"./live-CWmC00by.js";(function(){const{h:b,render:P}=O,{useState:u,useEffect:R,useRef:o}=V,a=z.bind(b),n=new Date().getFullYear();function r(){return a`<a href="/" style=${{textDecoration:"none",display:"inline-block",verticalAlign:"middle"}}>
      <img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img"/>
    </a>`}function i(){const[v,d]=u(!1);return a`<header class="site-header">
      <div class="header-stripe"/>
      <div class="header-inner">
        <${r}/>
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
        <button class="hamburger" onClick=${()=>d(!0)}><span/><span/><span/></button>
      </div>
      <div class=${"mobile-nav"+(v?" open":"")}>
        <div class="mobile-nav-top"><${r}/><button class="close-btn" onClick=${()=>d(!1)}><i class="fas fa-times"/></button></div>
        <a href="/" onClick=${()=>d(!1)}>Home</a>
        <a href="/about" onClick=${()=>d(!1)}>About</a>
        <a href="/livescore" onClick=${()=>d(!1)}>Livescore</a>
        <a href="/browse" onClick=${()=>d(!1)}>Browse</a>
        <a href="/leaderboard" onClick=${()=>d(!1)}>Leaderboard</a>
        <a href="/competitions" onClick=${()=>d(!1)}>Competitions & Trials</a>
        <a href="/pricing" onClick=${()=>d(!1)}>Pricing</a>
        <a href="/contact" onClick=${()=>d(!1)}>Contact</a>
        <a href="/register" style="color:var(--gold);font-weight:700" onClick=${()=>d(!1)}>Register / Sign In</a>
      </div>
    </header>`}function l(){return a`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${r}/>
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
        <span>© ${n} EnejiStats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a></span>
      </div>
    </footer>`}function e(){const[v,d]=u(null),[x,w]=u(!0),[g,k]=u(!1),[B,D]=u("overview"),[I,_]=u([]),[T,y]=u([]),A=!!localStorage.getItem("enejistats_token"),m=J(["clubs","club_squads","players","matches","stat_submissions"],6e3),q=o(m);R(()=>{const c=new URLSearchParams(window.location.search).get("id")||window.__CLUB__&&window.__CLUB__.id||"";if(!c){k(!0),w(!1);return}const S=q.current!==m;q.current=m,(async()=>{S||w(!0);try{const j=await fetch("/api/public/clubs/"+encodeURIComponent(c));if(!j.ok)throw new Error;const N=await j.json();d(N);const F=L=>fetch(L).then(W=>{if(!W.ok)throw new Error("HTTP "+W.status);return W.json()}),G=L=>Array.isArray(L)?L:L&&Array.isArray(L.data)?L.data:[],[H,U]=await Promise.allSettled([F("/api/public/clubs/"+encodeURIComponent(c)+"/squad"),F("/api/public/clubs/"+encodeURIComponent(c)+"/matches")]);H.status==="fulfilled"&&_(G(H.value)),U.status==="fulfilled"&&y(G(U.value))}catch{S||k(!0)}finally{w(!1)}})()},[m]);const p=t=>{try{return new Date(t).toLocaleDateString("en-NG",{day:"numeric",month:"short"})}catch{return t}};if(x)return a`<div><${i}/>
      <div class="profile-hero"><div class="container hero-grid">
        <div class="skeleton" style="width:100px;height:100px;border-radius:12px"/>
        <div><div class="skeleton" style="width:220px;height:28px;margin-bottom:0.75rem"/>
          <div class="skeleton" style="width:300px;height:16px;margin-bottom:0.5rem"/>
          <div class="skeleton" style="width:250px;height:16px"/></div>
      </div></div>
      <${l}/></div>`;if(g)return a`<div><${i}/>
      <div class="not-found container">
        <i class="fas fa-shield-slash"/>
        <h2>Club not found</h2>
        <p style="color:var(--muted);margin:0.75rem 0 1.5rem">This club profile does not exist or has been removed.</p>
        <a href="/browse?type=clubs" class="btn-sm-gold">Browse Clubs</a>
      </div>
      <${l}/></div>`;const s=v,f=s.season||{},h=f.wins||0,$=f.draws||0,C=f.losses||0,E=h+$+C||1,M=Math.round(h/E*100);return a`<div>
      <${i}/>

      <div class="profile-hero">
        <div class="container hero-grid">
          <div class="club-badge">
            ${s.badge_url||s.badge?a`<img src=${s.badge_url||s.badge} alt=${s.name} onError=${t=>t.target.style.display="none"}/>`:(s.name||"?")[0]}
          </div>
          <div class="club-info">
            <h1>
              ${s.name}
              ${s.verified&&a`<span class="verified-badge"><i class="fas fa-circle-check"/> Verified</span>`}
            </h1>
            <div class="hero-meta-row">
              <span><i class="fas fa-location-dot"/> ${[s.city,s.lga,s.state,s.country].filter((t,c,S)=>t&&S.indexOf(t)===c).join(", ")||"Location not provided"}</span>
              <span><i class="fas fa-layer-group"/> ${s.league||s.category||"—"}</span>
              ${s.founded&&a`<span><i class="fas fa-calendar"/> Est. ${s.founded}</span>`}
              ${s.coach&&a`<span><i class="fas fa-user-tie"/> ${s.coach}</span>`}
            </div>
            <div class="hero-stats-grid">
              <div class="hs"><div class="hs-val">${f.points||0}</div><div class="hs-label">Points</div></div>
              <div class="hs"><div class="hs-val">${h}</div><div class="hs-label">Wins</div></div>
              <div class="hs"><div class="hs-val">${$}</div><div class="hs-label">Draws</div></div>
              <div class="hs"><div class="hs-val">${C}</div><div class="hs-label">Losses</div></div>
              <div class="hs"><div class="hs-val">${M}%</div><div class="hs-label">Win Rate</div></div>
            </div>
            <div class="hero-actions">
              <a href="/browse?type=clubs" class="btn-sm-outline"><i class="fas fa-arrow-left"/> Back to Browse</a>
              <button class="btn-sm-gold" style="cursor:pointer;border:none;padding:0.45rem 1rem;border-radius:6px;font-weight:700;font-size:0.82rem;display:inline-flex;align-items:center;gap:0.4rem" onClick=${()=>window.openShareModal({type:"club",name:s.name,sub:(s.league||s.category||"")+" · "+(s.city||"")+(s.state?", "+s.state:""),photo:s.badge_url||s.badge||null,verified:!!s.verified,rating:null,initials:(s.name||"?")[0].toUpperCase(),stats:[{val:h,label:"Wins"},{val:$,label:"Draws"},{val:C,label:"Losses"},{val:f.points||0,label:"Points"}]})}><i class="fas fa-share-nodes"/> Share Profile</button>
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
                ${[["City",s.city||"—"],["State",s.state||"—"],["League",s.league||"—"],["Category",s.category||"—"],["Founded",s.founded||"—"],["Head Coach",s.coach||"—"],["Stadium Capacity",s.capacity?s.capacity.toLocaleString():"—"],["Club Colours",s.colours||"—"]].map(([t,c])=>a`<div class="info-row"><span class="info-row-label">${t}</span><span class="info-row-val">${c}</span></div>`)}
              </div>
            </div>

            <div class="info-card">
              <div class="card-head"><i class="fas fa-chart-bar"/> Season Record</div>
              <div class="info-rows">
                <div class="info-row"><span class="info-row-label">Goals For</span><span class="info-row-val" style="color:var(--success)">${f.goals_for||0}</span></div>
                <div class="info-row"><span class="info-row-label">Goals Against</span><span class="info-row-val" style="color:var(--danger)">${f.goals_against||0}</span></div>
                <div class="info-row"><span class="info-row-label">Goal Difference</span><span class="info-row-val">+${(f.goals_for||0)-(f.goals_against||0)}</span></div>
                <div class="info-row"><span class="info-row-label">Clean Sheets</span><span class="info-row-val">${f.clean_sheets||0}</span></div>
                <div class="info-row"><span class="info-row-label">Matches Played</span><span class="info-row-val">${f.matches||0}</span></div>
              </div>
            </div>
          </div>

          <!-- MAIN -->
          <div>
            <div class="tabs-bar">
              ${[["overview","Overview","fa-chart-line"],["squad","Squad","fa-users"],["matches","Matches","fa-futbol"]].map(([t,c,S])=>a`
                <button key=${t} class=${"tab-btn"+(B===t?" active":"")} onClick=${()=>D(t)}>
                  <i class=${"fas "+S}/> ${c}
                </button>`)}
            </div>

            ${B==="overview"&&a`<div>
              <div class="stat-grid">
                ${[["Goals For",f.goals_for||0],["Goals Against",f.goals_against||0],["Clean Sheets",f.clean_sheets||0],["Win Rate",M+"%"]].map(([t,c])=>a`<div class="stat-card"><div class="stat-val">${c}</div><div class="stat-label">${t}</div></div>`)}
              </div>
              <div class="info-card">
                <div class="card-head"><i class="fas fa-trophy"/> Form Guide</div>
                <div style="padding:1.25rem;display:flex;gap:0.4rem;flex-wrap:wrap">
                  ${T.slice(0,10).map((t,c)=>{const S=t.result==="W"?"result-w":t.result==="L"?"result-l":"result-d";return a`<span key=${c} class=${"result-badge "+S} title=${t.opponent+" "+t.score}>${t.result}</span>`})}
                </div>
              </div>
            </div>`}

            ${B==="squad"&&a`<div>
              ${I.length===0?a`<div style="text-align:center;padding:3rem;color:var(--muted)"><i class="fas fa-users" style="font-size:2.5rem;margin-bottom:1rem;display:block"/>No squad data available.</div>`:a`<div class="squad-grid">
                ${I.map(t=>a`<div key=${t.id} class="squad-card" onClick=${()=>window.location.href="/players/"+encodeURIComponent(t.id)}>
                  <div class="squad-avatar">
                    ${t.photo_url?a`<img src=${t.photo_url} alt=${t.name} onError=${c=>c.target.style.display="none"}/>`:(t.name||"?")[0]}
                  </div>
                  <div class="squad-no">#${t.number||"—"}</div>
                  <div class="squad-name">${t.name}</div>
                  <div class="squad-pos">${t.position||"—"}</div>
                </div>`)}
              </div>`}
              ${!A&&a`<div class="paywall-card">
                <h3><i class="fas fa-lock" style="color:var(--gold)"/> Full Squad Details Locked</h3>
                <p>Register free to view full squad stats, contact information, and more.</p>
                <a href="/register" class="btn-sm-gold">Get Started Free</a>
              </div>`}
            </div>`}

            ${B==="matches"&&a`<div>
              <div class="match-table-wrap">
                <table class="match-table">
                  <thead><tr><th>Date</th><th>Opponent</th><th>H/A</th><th>Comp.</th><th>Result</th><th>Score</th></tr></thead>
                  <tbody>
                    ${T.length===0?a`<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:2rem">No match history available.</td></tr>`:T.map(t=>{const c=t.result==="W"?"result-w":t.result==="L"?"result-l":"result-d";return a`<tr key=${t.id}>
                        <td style="white-space:nowrap;color:var(--muted)">${p(t.date)}</td>
                        <td><strong>${t.opponent||"—"}</strong></td>
                        <td style="color:var(--muted);font-size:0.8rem">${t.location||"—"}</td>
                        <td style="color:var(--muted);font-size:0.8rem">${t.competition||"—"}</td>
                        <td><span class=${"result-badge "+c}>${t.result||"?"}</span></td>
                        <td style="font-weight:700">${t.score||"—"}</td>
                      </tr>`})}
                  </tbody>
                </table>
              </div>
              ${!A&&a`<div class="paywall-card">
                <h3><i class="fas fa-lock" style="color:var(--gold)"/> Full Match Stats Locked</h3>
                <p>Sign in to view detailed match reports, player ratings per game, and more.</p>
                <a href="/register" class="btn-sm-gold">Get Started Free</a>
              </div>`}
            </div>`}
          </div>
        </div>
      </div>
      <${l}/>
    </div>`}P(a`<${e}/>`,document.getElementById("app"))})();(function(){var b=null;function P(){b&&(b.remove(),b=null)}function u(o,a,n,r,i,l){o.beginPath(),o.moveTo(a+l,n),o.lineTo(a+r-l,n),o.quadraticCurveTo(a+r,n,a+r,n+l),o.lineTo(a+r,n+i-l),o.quadraticCurveTo(a+r,n+i,a+r-l,n+i),o.lineTo(a+l,n+i),o.quadraticCurveTo(a,n+i,a,n+i-l),o.lineTo(a,n+l),o.quadraticCurveTo(a,n,a+l,n),o.closePath()}function R(o,a,n){var r=Math.min(window.devicePixelRatio||1,2),i=480,l=270;o.width=i*r,o.height=l*r,o.style.width=i+"px",o.style.height=l+"px";var e=o.getContext("2d");e.scale(r,r);var v=e.createLinearGradient(0,0,i,l);v.addColorStop(0,"#0a1535"),v.addColorStop(1,"#162060"),e.fillStyle=v,e.fillRect(0,0,i,l);var d=e.createRadialGradient(i*.8,l*.8,10,i*.8,l*.8,200);d.addColorStop(0,"rgba(245,184,0,0.09)"),d.addColorStop(1,"rgba(0,0,0,0)"),e.fillStyle=d,e.fillRect(0,0,i,l),e.fillStyle="#f5b800",e.fillRect(0,0,i,5);var x=75,w=125,g=54;if(e.save(),e.beginPath(),e.arc(x,w,g,0,Math.PI*2),e.fillStyle="#1e2d60",e.fill(),e.strokeStyle="#f5b800",e.lineWidth=3,e.stroke(),n&&n.naturalWidth>0)try{e.clip();var k=Math.min(n.naturalWidth,n.naturalHeight),B=(n.naturalWidth-k)/2,D=(n.naturalHeight-k)/2;e.drawImage(n,B,D,k,k,x-g,w-g,g*2,g*2)}catch{}else e.fillStyle="#f5b800",e.font="bold 34px Arial",e.textAlign="center",e.textBaseline="middle",e.fillText(a.initials||"?",x,w+2);e.restore(),a.verified&&(e.save(),e.fillStyle="#f5b800",e.beginPath(),e.arc(x+g-4,w-g+5,9,0,Math.PI*2),e.fill(),e.fillStyle="#0d1b3e",e.font="bold 11px Arial",e.textAlign="center",e.textBaseline="middle",e.fillText("✓",x+g-4,w-g+5),e.restore()),e.save(),e.textBaseline="alphabetic",e.textAlign="right";var I=i-54,_=19,T=e.createRadialGradient(I+1,_-1,.5,I,_,6);T.addColorStop(0,"#1a4fa0"),T.addColorStop(1,"#f5b800"),e.fillStyle=T,e.beginPath(),e.arc(I,_,5,0,Math.PI*2),e.fill(),e.font="bold 14px Arial",e.fillStyle="#fff",e.fillText("Ene",i-66,32),e.fillStyle="#fff",e.fillText("ȷı",i-44,32),e.fillStyle="#f5b800",e.fillText("Stats",i-8,32),e.restore();var y=146;e.fillStyle="#ffffff";var A=22;for(e.font="bold "+A+"px Arial";e.measureText(a.name||"").width>i-y-16&&A>14;)A--,e.font="bold "+A+"px Arial";e.textAlign="left",e.textBaseline="alphabetic",e.fillText(a.name||"",y,55),e.font="12px Arial",e.fillStyle="rgba(255,255,255,0.7)";var m=a.sub||"";e.measureText(m).width>i-y-16&&(m=m.slice(0,Math.floor(m.length*(i-y-16)/e.measureText(m).width)-3)+"..."),e.fillText(m,y,76);var q=a.stats||[],p=62,s=46,f=8,h=100;if(q.forEach(function(E,M){var t=y+M*(p+f);e.fillStyle="rgba(245,184,0,0.13)",u(e,t,h,p,s,7),e.fill(),e.strokeStyle="rgba(245,184,0,0.3)",e.lineWidth=1,u(e,t,h,p,s,7),e.stroke(),e.fillStyle="#f5b800",e.font="bold 19px Arial",e.textAlign="center",e.textBaseline="alphabetic",e.fillText(String(E.val),t+p/2,h+28),e.fillStyle="rgba(255,255,255,0.6)",e.font="9px Arial",e.fillText(E.label,t+p/2,h+41)}),a.rating!=null){var $=y+q.length*(p+f);e.fillStyle="#004aad",u(e,$,h,p,s,7),e.fill(),e.strokeStyle="#f5b800",e.lineWidth=1.5,u(e,$,h,p,s,7),e.stroke(),e.fillStyle="#f5b800",e.font="bold 19px Arial",e.textAlign="center",e.fillText(typeof a.rating=="number"?a.rating.toFixed(1):String(a.rating),$+p/2,h+28),e.fillStyle="rgba(255,255,255,0.6)",e.font="9px Arial",e.fillText("Rating",$+p/2,h+41)}e.fillStyle="rgba(0,0,0,0.42)",e.fillRect(0,l-32,i,32),e.font="11px Arial",e.fillStyle="rgba(245,184,0,0.85)",e.textAlign="left",e.textBaseline="middle",e.fillText("enejistats.com",12,l-16),e.fillStyle="rgba(255,255,255,0.55)",e.textAlign="right";var C=window.location.href;C.length>58&&(C=C.slice(0,55)+"..."),e.fillText(C,i-12,l-16)}window.openShareModal=function(o){P();var a=o.type==="club"?"Club":"Player",n=!!navigator.share;b=document.createElement("div"),b.className="share-modal-overlay",b.innerHTML='<div class="share-modal"><div class="share-modal-head"><span class="share-modal-title"><i class="fas fa-share-nodes"></i>&nbsp;Share '+a+' Profile</span><button class="share-modal-close" id="shareClose">&times;</button></div><canvas id="shareCanvas"></canvas><div class="share-btns"><button class="share-btn share-btn-gold" id="shareDlBtn"><i class="fas fa-download"></i>&nbsp;Download Card</button>'+(n?'<button class="share-btn share-btn-native" id="shareNativeBtn"><i class="fas fa-share"></i>&nbsp;Share</button>':"")+'<button class="share-btn share-btn-outline" id="shareCopyBtn"><i class="fas fa-link"></i>&nbsp;Copy Link</button></div><div class="share-link-row"><input class="share-link-input" id="shareLinkIn" readonly/></div><div class="share-copied" id="shareCopiedMsg"></div></div>',b.addEventListener("click",function(v){v.target===b&&P()}),document.body.appendChild(b);var r=document.getElementById("shareCanvas"),i=document.getElementById("shareLinkIn"),l=document.getElementById("shareCopiedMsg");if(i.value=window.location.href,document.getElementById("shareClose").onclick=P,o.photo){var e=new Image;e.crossOrigin="anonymous",e.onload=function(){R(r,o,e)},e.onerror=function(){R(r,o,null)},e.src=o.photo}else R(r,o,null);document.getElementById("shareDlBtn").onclick=function(){var v=document.createElement("a");v.download="enejistats-"+o.type+"-profile.png",v.href=r.toDataURL("image/png"),v.click()},n&&(document.getElementById("shareNativeBtn").onclick=function(){r.toBlob(function(v){var d=new File([v],"enejistats-profile.png",{type:"image/png"});navigator.share({title:"EnejiStats Profile",url:window.location.href,files:[d]}).catch(function(){navigator.share({title:"EnejiStats Profile",url:window.location.href}).catch(function(){})})})}),document.getElementById("shareCopyBtn").onclick=function(){navigator.clipboard?navigator.clipboard.writeText(window.location.href).then(function(){l.textContent="✓ Link copied to clipboard!",setTimeout(function(){l.textContent=""},2500)}):(i.select(),document.execCommand("copy"),l.textContent="✓ Copied!",setTimeout(function(){l.textContent=""},2500))}}})();
