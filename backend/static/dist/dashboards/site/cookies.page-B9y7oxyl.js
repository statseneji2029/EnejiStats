import{h as A,p as I,a as T}from"./htm.module-ColuG08O.js";(function(){const{h:m,render:y}=I,{useState:c,useEffect:u}=T,t=A.bind(m),b=new Date().getFullYear();function v(){const[s,e]=c(!1);return t`<header class="site-header">
      <div class="header-inner">
        <a href="/"><img src="/static/images/eneji-stats-branding.png" alt="EnejiStats" class="eneji-logo-img eneji-logo-standalone"/></a>
        <nav><ul class="nav-links">
          <li><a href="/">Home</a></li>
          <li><a href="/about">About</a></li>
          <li><a href="/livescore">Livescore</a></li>
          <li class="dropdown">
            <a class="dropdown-toggle" href="#">Stats Area <i class="fas fa-chevron-down" style="font-size:0.65rem"></i></a>
            <div class="dropdown-menu"><a href="/browse">Player</a><a href="/browse">Browse</a></div>
          </li>
          <li><a href="/leaderboard">Leaderboard</a></li>
          <li><a href="/competitions">Competitions & Trials</a></li>
          <li><a href="/pricing">Pricing</a></li>
          <li><a href="/contact">Contact</a></li>
          <li><a href="/register" class="btn-nav">Register / Sign In</a></li>
        </ul></nav>
        <button class="hamburger" onClick=${()=>e(!0)} aria-label="Open menu"><span></span><span></span><span></span></button>
      </div>
      <div class=${"mobile-nav"+(s?" open":"")}>
        <button class="mobile-nav-close" onClick=${()=>e(!1)}><i class="fas fa-times"></i></button>
        <a href="/" onClick=${()=>e(!1)}>Home</a>
        <a href="/about" onClick=${()=>e(!1)}>About</a>
        <a href="/livescore" onClick=${()=>e(!1)}>Livescore</a>
        <a href="/pricing" onClick=${()=>e(!1)}>Pricing</a>
        <a href="/contact" onClick=${()=>e(!1)}>Contact</a>
        <a href="/register" style="color:var(--primary);font-weight:700" onClick=${()=>e(!1)}>Register / Sign In</a>
      </div>
    </header>`}function k(){return t`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <h4>About Enejistats</h4>
          <p>Leading football talent tracking in Nigeria. Connecting players, clubs, scouts, and agents through verified data.</p>
          <p style="margin-top:0.6rem;font-style:italic;font-size:0.82rem;color:rgba(255,255,255,0.45)">Tracking talent with precision, integrity and reliability.</p>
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
            <li><a href="/browse">Player Stats</a></li>
            <li><a href="/browse?type=clubs">Club Stats</a></li>
            <li><a href="/register?role=dco">Become a Data Scout</a></li>
            <li><a href="/register?role=scout">Become a Scout</a></li>
            <li><a href="/register?role=agent">Agent Programme</a></li>
          </ul>
        </div>
        <div class="footer-col">
          <h4>Connect</h4>
          <ul><li><a href="mailto:enejistats@gmail.com"><i class="fas fa-envelope" style="width:16px"></i> enejistats@gmail.com</a></li></ul>
          <div class="social-links">
            <a href="#" aria-label="Twitter/X"><i class="fab fa-x-twitter"></i></a>
            <a href="#" aria-label="Facebook"><i class="fab fa-facebook-f"></i></a>
            <a href="#" aria-label="Instagram"><i class="fab fa-instagram"></i></a>
            <a href="#" aria-label="LinkedIn"><i class="fab fa-linkedin-in"></i></a>
            <a href="#" aria-label="YouTube"><i class="fab fa-youtube"></i></a>
          </div>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${b} Enejistats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`}function w({onManage:s}){const[e,l]=c(!1),[d,a]=c(!1),[r,o]=c({functional:!0,analytics:!1,marketing:!1});u(()=>{localStorage.getItem("enejistats_cookie_consent")||l(!0)},[]);function f(){localStorage.setItem("enejistats_cookie_consent",JSON.stringify({essential:!0,functional:!0,analytics:!0,marketing:!0})),l(!1)}function h(){localStorage.setItem("enejistats_cookie_consent",JSON.stringify({essential:!0,functional:!1,analytics:!1,marketing:!1})),l(!1)}function j(){localStorage.setItem("enejistats_cookie_consent",JSON.stringify({essential:!0,...r})),l(!1),a(!1)}const E=[{key:"essential",label:"Essential Cookies",desc:"Required for site function.",locked:!0},{key:"functional",label:"Functional Cookies",desc:"Remember preferences."},{key:"analytics",label:"Analytics Cookies",desc:"Understand site usage."},{key:"marketing",label:"Marketing Cookies",desc:"Relevant advertisements."}];return t`
      ${d&&t`<${()=>t`<div class="modal-overlay" onClick=${i=>i.target===i.currentTarget&&a(!1)}>
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>Manage Cookie Preferences</h3>
        ${E.map(i=>t`<div class="pref-row" key=${i.key}>
          <div><label for=${"ck-"+i.key}>${i.label}</label><span>${i.desc}</span></div>
          <label class="toggle-switch">
            <input id=${"ck-"+i.key} type="checkbox" checked=${i.locked||r[i.key]} disabled=${i.locked}
              onChange=${P=>!i.locked&&o(_=>({..._,[i.key]:P.target.checked}))}/>
            <span class="toggle-slider"></span>
          </label>
        </div>`)}
        <div class="modal-actions">
          <button class="btn-reject-all" onClick=${h}>Reject All</button>
          <button class="btn-save-pref" onClick=${j}>Save Preferences</button>
        </div>
      </div>
    </div>`}/>`}
      ${e&&t`<div class="cookie-banner">
        <div class="cookie-inner">
          <p class="cookie-text">We use cookies. See our <a href="/cookies">Cookie Policy</a> and <a href="/privacy-terms">Privacy Policy</a>.</p>
          <div class="cookie-actions">
            <button class="cookie-btn manage" onClick=${()=>a(!0)}>Manage preferences</button>
            <button class="cookie-btn reject" onClick=${h}>Reject non-essential</button>
            <button class="cookie-btn accept" onClick=${f}>Accept all</button>
          </div>
        </div>
      </div>`}`}const p=[{id:"what-are",title:"What Are Cookies?",num:1},{id:"categories",title:"Categories of Cookies We Use",num:2},{id:"specific",title:"Specific Cookies Table",num:3},{id:"managing",title:"Managing Your Preferences",num:4},{id:"third-party",title:"Third-Party Cookies",num:5},{id:"updates",title:"Policy Updates",num:6},{id:"contact",title:"Contact",num:7}],$=[{name:"enejistats_token",category:"Essential",purpose:"Stores your authentication token for the current session.",duration:'Session / 30 days (if "Remember me" is checked)',provider:"Enejistats"},{name:"enejistats_role",category:"Essential",purpose:"Stores your user role for correct dashboard routing.",duration:"Session / 30 days",provider:"Enejistats"},{name:"enejistats_user_id",category:"Essential",purpose:"Stores your user identifier for API calls.",duration:"Session / 30 days",provider:"Enejistats"},{name:"enejistats_name",category:"Essential",purpose:"Stores your display name for the dashboard header.",duration:"Session / 30 days",provider:"Enejistats"},{name:"enejistats_avatar",category:"Functional",purpose:"Stores your profile avatar URL for quick display.",duration:"Session / 30 days",provider:"Enejistats"},{name:"enejistats_cookie_consent",category:"Essential",purpose:"Stores your cookie consent preferences.",duration:"12 months",provider:"Enejistats"},{name:"enejistats_remember",category:"Functional",purpose:"Indicates whether extended token persistence is enabled.",duration:"30 days",provider:"Enejistats"},{name:"_flw_*",category:"Essential",purpose:"Payment session cookies used by configured payment providers during checkout.",duration:"Session",provider:"Flutterwave"},{name:"_ga, _gid",category:"Analytics",purpose:"Google Analytics cookies used to track site usage and performance (if analytics consent is granted).",duration:"2 years / 24 hours",provider:"Google (third party)"},{name:"fbp, _fbp",category:"Marketing",purpose:"Facebook Pixel cookies for marketing attribution (if marketing consent is granted).",duration:"90 days",provider:"Meta (third party)"}],g={Essential:{bg:"#eff6ff",color:"#1d4ed8"},Functional:{bg:"#f0fdf4",color:"#15803d"},Analytics:{bg:"#fff7ed",color:"#c2410c"},Marketing:{bg:"#fdf4ff",color:"#7e22ce"}};function n({id:s,num:e,title:l,children:d}){return t`<section id=${s}>
      <h2>
        <span class="num">${e}</span>${l}
        <a href=${"#"+s} class="anchor-link"><i class="fas fa-link"></i></a>
      </h2>
      ${d}
    </section>`}function C({activeId:s}){return t`<nav class="toc" aria-label="Table of contents">
      <h3>Contents</h3>
      <ol>
        ${p.map(e=>t`<li key=${e.id}><a href=${"#"+e.id} class=${s===e.id?"active":""}>${e.title}</a></li>`)}
      </ol>
    </nav>`}function S(){const[s,e]=c(""),[l,d]=c(!1);return u(()=>{const a=new IntersectionObserver(r=>{r.forEach(o=>{o.isIntersecting&&e(o.target.id)})},{rootMargin:"-60px 0px -70% 0px"});return p.forEach(r=>{const o=document.getElementById(r.id);o&&a.observe(o)}),()=>a.disconnect()},[]),t`
      <${v} />
      <div class="page-hero">
        <div class="inner">
          <h1>Cookie Policy</h1>
          <p class="meta">Last updated: 18 May 2025</p>
          <p class="summary">This policy explains how Enejistats uses cookies and similar tracking technologies, and how you can manage your preferences.</p>
        </div>
      </div>
      <div class="doc-layout">
        <${C} activeId=${s} />
        <div class="doc-content">

          <${n} id="what-are" num=${1} title="What Are Cookies?">
            <p>Cookies are small text files placed on your device when you visit a website. They allow the website to recognise your device on subsequent visits, remember your preferences, and provide a more personalised experience.</p>
            <p>Similar technologies include:</p>
            <ul>
              <li><strong>localStorage / sessionStorage:</strong> Browser-based key-value stores used by Enejistats to securely persist your authentication token and preferences within the browser tab or session.</li>
              <li><strong>Web beacons:</strong> Tiny image files embedded in pages or emails used by analytics and marketing partners to track interactions.</li>
              <li><strong>Pixels:</strong> Script-based tracking tools used for conversion attribution by third-party advertising platforms.</li>
            </ul>
            <p>Cookies can be "session" cookies (deleted when you close your browser) or "persistent" cookies (remain on your device for a set period). They can be set by Enejistats directly ("first-party") or by third-party services we use.</p>
          <//>

          <${n} id="categories" num=${2} title="Categories of Cookies We Use">
            <div class="cookie-type-grid">
              <div class="cookie-type-card">
                <div class="ct-icon essential"><i class="fas fa-shield-halved"></i></div>
                <h4>Essential Cookies</h4>
                <p>Strictly necessary for the platform to function. They enable login, session management, and payment processing. Cannot be disabled.</p>
                <span class="required-badge">Always active</span>
              </div>
              <div class="cookie-type-card">
                <div class="ct-icon functional"><i class="fas fa-sliders"></i></div>
                <h4>Functional Cookies</h4>
                <p>Remember your preferences and settings such as "Remember me" and avatar display. Improve your experience across sessions.</p>
              </div>
              <div class="cookie-type-card">
                <div class="ct-icon analytics"><i class="fas fa-chart-line"></i></div>
                <h4>Analytics Cookies</h4>
                <p>Help us understand how visitors use the platform so we can improve features, fix issues, and measure performance.</p>
              </div>
              <div class="cookie-type-card">
                <div class="ct-icon marketing"><i class="fas fa-bullhorn"></i></div>
                <h4>Marketing Cookies</h4>
                <p>Set by advertising partners to show relevant advertisements and measure the effectiveness of marketing campaigns.</p>
              </div>
            </div>
          <//>

          <${n} id="specific" num=${3} title="Specific Cookies Table">
            <p>The table below lists the specific cookies and local storage items used by Enejistats and its third-party partners.</p>
            <div style="overflow-x:auto">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Category</th>
                    <th>Purpose</th>
                    <th>Duration</th>
                    <th>Provider</th>
                  </tr>
                </thead>
                <tbody>
                  ${$.map((a,r)=>{var o,f;return t`<tr key=${r}>
                    <td><code style="font-size:0.82rem;background:#f1f5f9;padding:0.1rem 0.4rem;border-radius:4px">${a.name}</code></td>
                    <td><span style=${"background:"+(((o=g[a.category])==null?void 0:o.bg)||"#f1f5f9")+";color:"+(((f=g[a.category])==null?void 0:f.color)||"#475569")+";font-size:0.72rem;font-weight:700;padding:0.15rem 0.5rem;border-radius:20px;white-space:nowrap"}>${a.category}</span></td>
                    <td style="font-size:0.84rem">${a.purpose}</td>
                    <td style="font-size:0.82rem;white-space:nowrap">${a.duration}</td>
                    <td style="font-size:0.82rem">${a.provider}</td>
                  </tr>`})}
                </tbody>
              </table>
            </div>
          <//>

          <${n} id="managing" num=${4} title="Managing Your Preferences">
            <p>You have full control over non-essential cookies. You can manage your preferences in the following ways:</p>
            <ul>
              <li><strong>Cookie consent banner:</strong> When you first visit Enejistats, a banner allows you to accept all, reject non-essential, or customise your preferences.</li>
              <li><strong>Preference manager:</strong> Click the button below at any time to review and update your cookie settings.</li>
              <li><strong>Browser settings:</strong> Most browsers allow you to block or delete cookies. Note that blocking essential cookies will prevent you from logging in. See your browser's help documentation for instructions.</li>
              <li><strong>Opt-out links:</strong> For Google Analytics, visit <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener">tools.google.com/dlpage/gaoptout</a>. For Facebook, visit <a href="https://www.facebook.com/settings/?tab=ads" target="_blank" rel="noopener">facebook.com/settings/?tab=ads</a>.</li>
            </ul>
            <button class="manage-btn" onClick=${()=>{localStorage.removeItem("enejistats_cookie_consent"),window.location.reload()}}>
              <i class="fas fa-sliders"></i> Open Cookie Preferences
            </button>
          <//>

          <${n} id="third-party" num=${5} title="Third-Party Cookies">
            <p>Enejistats integrates with third-party services that may place their own cookies on your device:</p>
            <ul>
              <li><strong>Flutterwave and OPay Checkout:</strong> Our payment processors may set essential cookies during the hosted checkout flow to maintain session integrity and prevent fraud. These are required for payment processing and cannot be disabled.</li>
              <li><strong>Google Analytics:</strong> If analytics consent is granted, Google Analytics collects aggregated, anonymised usage data. Google may combine this with data from other Google services. See <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google's Privacy Policy</a>.</li>
              <li><strong>Meta (Facebook) Pixel:</strong> If marketing consent is granted, the Facebook Pixel may be used for advertising attribution. See <a href="https://www.facebook.com/privacy/policy" target="_blank" rel="noopener">Meta's Privacy Policy</a>.</li>
            </ul>
            <p>Enejistats does not control the cookies set by these third parties. We recommend reviewing their respective privacy policies for more information.</p>
          <//>

          <${n} id="updates" num=${6} title="Policy Updates">
            <p>Enejistats may update this Cookie Policy from time to time to reflect changes in technology, law, or our practices. The "Last updated" date at the top of this page indicates when the policy was most recently revised.</p>
            <p>If we make material changes, we will notify you via the cookie banner or by email where required. Continued use of the platform after the effective date constitutes acceptance of the updated policy.</p>
          <//>

          <${n} id="contact" num=${7} title="Contact">
            <p>If you have questions about our use of cookies or wish to exercise your rights regarding cookie-related data:</p>
            <div class="legal-contact">
              <strong>Enejistats Data Protection Officer</strong><br/>
              Email: <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a><br/>
              Subject: "Cookie Policy Enquiry"
            </div>
          <//>

        </div>
      </div>
      <${k} />
      <${w} />`}y(t`<${S} />`,document.getElementById("app"))})();
