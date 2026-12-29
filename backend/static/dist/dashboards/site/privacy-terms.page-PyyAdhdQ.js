import{h as D,p as A,a as L}from"./htm.module-ColuG08O.js";(function(){const{h:y,render:v}=A,{useState:p,useEffect:g}=L,r=D.bind(y),b=new Date().getFullYear();function $(){const e=new URLSearchParams(window.location.search),i=["fullName","firstName","lastName","email","phone","userId","userType","userRole","userCategory","department","organization","businessName","registrationDate","acceptedDate","currentDate","applicationName","companyName"],s={};return i.forEach(o=>{const t=e.get(o);t&&(s[o]=decodeURIComponent(t))}),Object.keys(s).length?s:null}function w(){const[e,i]=p(!1);return r`<header class="site-header">
    <div class="header-inner">
      <a href="/" class="logo"><span class="eneji">ENEJI</span><span class="stats">STATS</span></a>
      <nav><ul class="nav-links">
        <li><a href="/">Home</a></li>
        <li><a href="/about">About</a></li>
        <li><a href="/livescore">Livescore</a></li>
        <li><a href="/pricing">Pricing</a></li>
        <li><a href="/contact">Contact</a></li>
        <li><a href="/register" class="btn-nav">Register / Sign In</a></li>
      </ul></nav>
      <button class="hamburger" onClick=${()=>i(!0)} aria-label="Open menu">
        <span></span><span></span><span></span>
      </button>
    </div>
    <div class=${"mobile-nav"+(e?" open":"")}>
      <button class="mobile-nav-close" onClick=${()=>i(!1)}><i class="fas fa-times"></i></button>
      <a href="/" onClick=${()=>i(!1)}>Home</a>
      <a href="/about" onClick=${()=>i(!1)}>About</a>
      <a href="/livescore" onClick=${()=>i(!1)}>Livescore</a>
      <a href="/pricing" onClick=${()=>i(!1)}>Pricing</a>
      <a href="/contact" onClick=${()=>i(!1)}>Contact</a>
      <a href="/register" style="color:var(--primary);font-weight:700" onClick=${()=>i(!1)}>Register / Sign In</a>
    </div>
  </header>`}function k(){return r`<footer class="site-footer">
    <div class="footer-grid">
      <div class="footer-col">
        <h4>About Enejistats</h4>
        <p>The leading platform for football talent tracking in Nigeria. Connecting players, clubs, scouts, and agents through verified data.</p>
        <p style="margin-top:.6rem;font-style:italic;font-size:.82rem;color:rgba(255,255,255,.45)">Tracking talent with precision, integrity and reliability.</p>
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
        <h4>Legal</h4>
        <ul>
          <li><a href="/privacy-terms">Terms of Service</a></li>
          <li><a href="/privacy-terms#privacy">Privacy Policy</a></li>
          <li><a href="/cookies">Cookie Policy</a></li>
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
      <span><a href="/privacy-terms">Terms & Privacy</a> · <a href="/cookies">Cookies</a></span>
    </div>
  </footer>`}function C(){const[e,i]=p(!1),[s,o]=p(!1),[t,c]=p({functional:!0,analytics:!1,marketing:!1});g(()=>{localStorage.getItem("enejistats_cookie_consent")||i(!0)},[]);function d(){localStorage.setItem("enejistats_cookie_consent",JSON.stringify({essential:!0,functional:!0,analytics:!0,marketing:!0})),i(!1)}function u(){localStorage.setItem("enejistats_cookie_consent",JSON.stringify({essential:!0,functional:!1,analytics:!1,marketing:!1})),i(!1)}function l(){localStorage.setItem("enejistats_cookie_consent",JSON.stringify({essential:!0,...t})),i(!1),o(!1)}return e?r`
    ${s&&r`<div class="modal-overlay" onClick=${n=>n.target===n.currentTarget&&o(!1)}>
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>Manage Cookie Preferences</h3>
        ${[{key:"essential",label:"Essential Cookies",desc:"Required for the site to function. Cannot be disabled.",locked:!0},{key:"functional",label:"Functional Cookies",desc:"Remember your preferences and settings."},{key:"analytics",label:"Analytics Cookies",desc:"Help us understand how visitors use the site."},{key:"marketing",label:"Marketing Cookies",desc:"Used to show relevant advertisements."}].map(n=>r`<div class="pref-row" key=${n.key}>
          <div><label for=${"pref-"+n.key}>${n.label}</label><span>${n.desc}</span></div>
          <label class="toggle-switch">
            <input id=${"pref-"+n.key} type="checkbox" checked=${n.locked||t[n.key]} disabled=${n.locked}
              onChange=${R=>!n.locked&&c(I=>({...I,[n.key]:R.target.checked}))}/>
            <span class="toggle-slider"></span>
          </label>
        </div>`)}
        <div class="modal-actions">
          <button class="btn-reject-all" onClick=${u}>Reject All</button>
          <button class="btn-save-pref" onClick=${l}>Save Preferences</button>
        </div>
      </div>
    </div>`}
    <div class="cookie-banner">
      <div class="cookie-inner">
        <p class="cookie-text">We use cookies to enhance your experience. See our <a href="/cookies">Cookie Policy</a> and <a href="/privacy-terms">Terms & Privacy</a>.</p>
        <div class="cookie-actions">
          <button class="cookie-btn manage" onClick=${()=>o(!0)}>Manage preferences</button>
          <button class="cookie-btn reject" onClick=${u}>Reject non-essential</button>
          <button class="cookie-btn accept" onClick=${d}>Accept all</button>
        </div>
      </div>
    </div>`:null}function P({data:e}){if(!e||!e.fullName||e.fullName==="Not provided")return null;const i=[{l:"Name",v:e.fullName},{l:"Email",v:e.email},{l:"Phone",v:e.phone},{l:"User Type",v:e.userType},{l:"Category",v:e.userCategory},e.businessName&&e.businessName!=="N/A"?{l:"Organisation",v:e.businessName}:null,{l:"Date",v:e.currentDate},{l:"User ID",v:e.userId,pending:!0}].filter(Boolean);return r`<div class="personalization-banner">
    <div class="inner">
      <h3><i class="fas fa-user-circle" aria-hidden="true"></i> This agreement has been personalised for: ${e.fullName}</h3>
      <div class="per-grid">
        ${i.map((s,o)=>r`<div key=${o} class="per-item">
          <span class="lbl">${s.l}</span>
          <span class=${"val"+(s.pending?" pending":"")}>${s.v||"—"}</span>
        </div>`)}
      </div>
    </div>
  </div>`}function m({sections:e,activeId:i}){return r`<nav class="toc" aria-label="Table of contents">
    <h3>Contents</h3>
    <ol>
      ${e.map(s=>r`<li key=${s.id}><a href=${"#"+s.id} class=${i===s.id?"active":""}>${s.title}</a></li>`)}
    </ol>
  </nav>`}function a({id:e,num:i,title:s,children:o}){return r`<section id=${e}>
    <h2>
      <span class="num">${i}</span>${s}
      <a href=${"#"+e} class="anchor-link" aria-label=${"Link to "+s}><i class="fas fa-link"></i></a>
    </h2>
    ${o}
  </section>`}const f=[{id:"acceptance",title:"Acceptance of Terms",num:1},{id:"eligibility",title:"Eligibility",num:2},{id:"registration",title:"Account Registration",num:3},{id:"roles",title:"Roles & Responsibilities",num:4},{id:"tokens",title:"Tokens & Subscriptions",num:5},{id:"data-collection",title:"Data Collection & Match Statistics",num:6},{id:"liveness",title:"Liveness Verification & Consent",num:7},{id:"gps",title:"GPS Location — Consent & Use",num:8},{id:"conduct",title:"User Conduct",num:9},{id:"ip",title:"Intellectual Property & Content",num:10},{id:"termination",title:"Termination",num:11},{id:"disclaimers",title:"Disclaimers",num:12},{id:"liability",title:"Limitation of Liability",num:13},{id:"law",title:"Governing Law",num:14},{id:"terms-contact",title:"Contact Us",num:15}],h=[{id:"controller",title:"Data Controller",num:1},{id:"categories",title:"Categories of Data Collected",num:2},{id:"purposes",title:"Purposes of Processing",num:3},{id:"legal-basis",title:"Legal Basis for Processing",num:4},{id:"sharing",title:"Sharing & Third Parties",num:5},{id:"storage",title:"Storage Locations & Security",num:6},{id:"retention",title:"Data Retention",num:7},{id:"cookies",title:"Cookies",num:8},{id:"rights",title:"Your Rights (NDPR)",num:9},{id:"children",title:"Children",num:10},{id:"international",title:"International Transfers",num:11},{id:"updates",title:"Policy Updates",num:12},{id:"contact-dpo",title:"Contact / DPO",num:13}];function S({regData:e}){const[i,s]=p(""),o=e&&e.applicationName||"Enejistats",t=e&&e.companyName||"Enejistats",c=e&&e.userType||"",d=e&&e.userCategory||"";return g(()=>{const u=new IntersectionObserver(l=>{l.forEach(n=>{n.isIntersecting&&s(n.target.id)})},{rootMargin:"-60px 0px -70% 0px"});return f.forEach(l=>{const n=document.getElementById(l.id);n&&u.observe(n)}),()=>u.disconnect()},[]),r`<div class="doc-layout">
    <${m} sections=${f} activeId=${i}/>
    <div class="doc-content" id="terms-rendered-content">
      <span class="doc-version-badge"><i class="fas fa-shield-check" style="font-size:.7rem"></i> Terms of Service v2.0 — Effective 18 May 2025</span>
      ${e&&e.fullName&&e.fullName!=="Not provided"?r`
        <div class="acceptance-record">
          <h3><i class="fas fa-user-check"></i> Personalised for This Registration</h3>
          <dl class="ar-grid">
            <div class="ar-item"><dt>Name</dt><dd>${e.fullName}</dd></div>
            <div class="ar-item"><dt>Email</dt><dd>${e.email||"—"}</dd></div>
            <div class="ar-item"><dt>Phone</dt><dd>${e.phone||"—"}</dd></div>
            <div class="ar-item"><dt>User Type</dt><dd>${c||"—"}</dd></div>
            <div class="ar-item"><dt>Category</dt><dd>${d||"—"}</dd></div>
            <div class="ar-item"><dt>Date</dt><dd>${e.currentDate||new Date().toLocaleDateString()}</dd></div>
            <div class="ar-item"><dt>User ID</dt><dd style="color:#94a3b8;font-style:italic">${e.userId||"Assigned after registration"}</dd></div>
          </dl>
        </div>`:null}

      <${a} id="acceptance" num=${1} title="Acceptance of Terms">
        <p>By accessing or using the ${o} platform (the "Service"), whether through our website, mobile application, or any related services, you acknowledge that you have read, understood, and agree to be bound by these Terms of Service ("Terms") and our Privacy Policy.</p>
        <p>If you are accessing the Service on behalf of an organisation, you represent that you have authority to bind that organisation to these Terms. If you do not agree to these Terms, you must not use the Service.</p>
        <p>${t} reserves the right to modify these Terms at any time. Continued use of the Service after any changes constitutes your acceptance of the revised Terms. We will notify registered users of material changes via email or in-app notification at least 14 days before changes take effect.</p>
      <//>

      <${a} id="eligibility" num=${2} title="Eligibility">
        <p>To use the ${o} platform, you must:</p>
        <ul>
          <li>Be at least 18 years of age, or 16 years with verifiable parental or guardian consent.</li>
          <li>Reside in a jurisdiction where the use of such services is permitted.</li>
          <li>Not have had a prior account suspended or terminated for violations of these Terms.</li>
          <li>Provide accurate, current, and complete information during the registration process.</li>
        </ul>
        <p>${t} reserves the right to refuse service, suspend, or terminate accounts at its sole discretion.</p>
      <//>

      <${a} id="registration" num=${3} title="Account Registration">
        <p>To access most features of the Service, you must create an account. You agree to:</p>
        <ul>
          <li>Provide truthful and accurate registration information, including your real name, valid email address, and phone number.</li>
          <li>Maintain the security and confidentiality of your account credentials.</li>
          <li>Promptly notify ${t} of any unauthorised access to your account.</li>
          <li>Accept responsibility for all activities conducted through your account.</li>
          <li>Not share, transfer, or sell your account to any third party.</li>
        </ul>
        <p>Certain roles (Player, Club, Agent, Scout, Data Collection Officer, Supervisor) require identity verification, liveness checks, and in some cases GPS location capture as part of the registration process. Details of how this data is handled are set out in our Privacy Policy.</p>
      <//>

      <${a} id="roles" num=${4} title="Roles & Responsibilities">
        <p>The ${o} platform serves multiple user roles, each with distinct capabilities and responsibilities${c?r`. Your current role: <strong>${c}</strong> (${d})`:null}:</p>
        <ul>
          <li><strong>Players:</strong> May request match statistics, manage their profiles, and view their performance data. Players are responsible for ensuring their personal information is accurate.</li>
          <li><strong>Clubs:</strong> May manage squad records, request match reports, and access aggregate statistics. Club administrators are responsible for the accuracy of squad and match data submitted.</li>
          <li><strong>Scouts:</strong> May discover talent and submit scouting reports. Scouts must conduct their activities ethically and in accordance with applicable laws.</li>
          <li><strong>Agents:</strong> May manage player portfolios and liaise with clubs and scouts. Agents must hold appropriate licences where required by law.</li>
          <li><strong>Data Collection Officers (DCOs):</strong> Are responsible for accurate, real-time match data collection. DCOs must attend assigned matches and submit data promptly.</li>
          <li><strong>Supervisors:</strong> Oversee DCO activities and validate submitted data within their assigned region.</li>
          <li><strong>Administrators / Sub-Admins:</strong> Manage platform configuration, user accounts, and dispute resolution.</li>
        </ul>
      <//>

      <${a} id="tokens" num=${5} title="Tokens & Subscriptions">
        <p>${t} uses a token economy to facilitate certain platform actions. Token costs and subscription prices are set exclusively by platform administrators. Current prices are always available at <a href="/pricing">enejistats.com/pricing</a> and via the platform API.</p>
        <p><strong>Token acquisition:</strong> Tokens may be purchased directly or earned through Data Scout activities.</p>
        <p><strong>Token flow:</strong> Tokens are locked when a request is submitted. They are deducted upon assignment or approval of a Data Collection Officer. If no DCO is assigned within 24 hours or an administrator declines the request, tokens are automatically refunded.</p>
        <p><strong>Subscriptions:</strong> Subscription plans provide enhanced features and may include token allocations. Subscription prices, periods, and features are admin-controlled.</p>
        <p><strong>Refunds:</strong> Token purchases are non-refundable once tokens have been used. Unused tokens are non-transferable and forfeited upon account termination. Subscription fees are non-refundable once a billing period has commenced.</p>
      <//>

      <${a} id="data-collection" num=${6} title="Data Collection & Live Match Statistics">
        <p>${t} collects, processes, and stores live football match statistics through its network of Data Collection Officers. By requesting statistics:</p>
        <ul>
          <li>Players and clubs consent to the collection and display of match-related performance data.</li>
          <li>All published statistics are attributed to the submitting DCO and reviewed by Supervisors.</li>
          <li>${t} does not guarantee the accuracy of any submitted statistics, though we implement verification processes to ensure quality.</li>
          <li>Match statistics data may be used in aggregated or anonymised form for platform analytics and public leaderboards.</li>
        </ul>
      <//>

      <${a} id="liveness" num=${7} title="Liveness Verification & Consent">
        <p>Certain registration and verification processes on ${o} require a liveness check — a secure, server-issued challenge phrase verified in real time. This requirement applies to Player, Club, Agent, Scout, DCO, and Supervisor registrations.</p>
        <p><strong>Purpose:</strong> Liveness verification is used solely to confirm the physical presence and identity of the user at the time of registration, and to prevent fraudulent account creation.</p>
        <p><strong>Consent:</strong> By proceeding through a liveness check, you explicitly consent to the temporary processing of your identity credentials for verification purposes only. The verification is performed via a secure server challenge — no biometric video or image is recorded or stored at any time.</p>
        <p>Full details of identity verification data handling, including retention schedules, are set out in Section 7 of the Privacy Policy.</p>
      <//>

      <${a} id="gps" num=${8} title="GPS Location — Consent & Use">
        <p>Certain platform actions require the capture of your GPS coordinates, including but not limited to: club registration (office/stadium location), player registration (current location), and DCO match check-in.</p>
        <p>By providing your GPS coordinates, you consent to:</p>
        <ul>
          <li>Capture of your location at the time of the relevant platform action.</li>
          <li>Use of that location for verification, assignment, and operational purposes only.</li>
          <li>Storage and handling of location data as described in the Privacy Policy.</li>
        </ul>
        <p>You may withdraw consent for location capture; however, this may prevent access to certain platform features. Full details of location data retention and third-party sharing are set out in the Privacy Policy.</p>
      <//>

      <${a} id="conduct" num=${9} title="User Conduct">
        <p>You agree not to use the ${o} platform to:</p>
        <ul>
          <li>Submit false, misleading, or fraudulent information, including fabricated match statistics.</li>
          <li>Impersonate any person, player, club, or organisation.</li>
          <li>Interfere with or disrupt the integrity or performance of the Service.</li>
          <li>Attempt to gain unauthorised access to any part of the platform or another user's account.</li>
          <li>Engage in any activity that violates applicable Nigerian law or international law.</li>
          <li>Harass, abuse, or harm other users, referees, DCOs, or platform staff.</li>
          <li>Use automated tools, bots, or scripts to access or scrape the Service.</li>
        </ul>
        <p>Violations may result in immediate account suspension, forfeiture of tokens, and referral to law enforcement where warranted.</p>
      <//>

      <${a} id="ip" num=${10} title="Intellectual Property & Content">
        <p>All platform software, design, trademarks, logos, and original content are the intellectual property of ${t} or its licensors and are protected by applicable Nigerian and international intellectual property law.</p>
        <p>By submitting content to the platform you grant ${t} a non-exclusive, royalty-free, worldwide licence to use, display, reproduce, and distribute such content for the purposes of operating and improving the Service. You retain ownership of content you submit.</p>
      <//>

      <${a} id="termination" num=${11} title="Termination">
        <p>You may terminate your account at any time by contacting ${t} support. Upon termination, your access to the Service will cease, and unused tokens and subscription balances will be forfeited.</p>
        <p>${t} may suspend or terminate your account without notice for material breaches of these Terms, fraudulent activity, non-payment, or for any other reason at our sole discretion.</p>
      <//>

      <${a} id="disclaimers" num=${12} title="Disclaimers">
        <p>The ${o} platform is provided on an "as is" and "as available" basis. To the fullest extent permitted by law, ${t} disclaims all warranties, express or implied, including but not limited to warranties of merchantability, fitness for a particular purpose, accuracy of match statistics, and uninterrupted operation.</p>
      <//>

      <${a} id="liability" num=${13} title="Limitation of Liability">
        <p>To the maximum extent permitted by applicable Nigerian law, ${t}, its directors, employees, agents, and affiliates shall not be liable for any indirect, incidental, special, consequential, or punitive damages arising from your use of or inability to use the Service.</p>
        <p>Our total liability to you for any cause of action shall not exceed the total amount paid by you to ${t} in the three (3) months preceding the claim.</p>
      <//>

      <${a} id="law" num=${14} title="Governing Law">
        <p>These Terms and any disputes arising from your use of the ${o} platform shall be governed by and construed in accordance with the laws of the Federal Republic of Nigeria, without regard to conflict of law principles. Any legal proceedings shall be subject to the exclusive jurisdiction of the courts located in Nigeria.</p>
      <//>

      <${a} id="terms-contact" num=${15} title="Contact Us">
        <p>If you have questions about these Terms of Service, please contact:</p>
        <div class="legal-contact">
          <strong>${t} Legal & Compliance</strong><br/>
          Email: <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a><br/>
          Subject line: "Terms of Service Enquiry"
        </div>
      <//>
    </div>
  </div>`}function T({regData:e}){const[i,s]=p(""),o=e&&e.applicationName||"Enejistats",t=e&&e.companyName||"Enejistats",c=e&&e.fullName&&e.fullName!=="Not provided"?e.fullName:null,d=e&&e.email||null;return g(()=>{const u=new IntersectionObserver(l=>{l.forEach(n=>{n.isIntersecting&&s(n.target.id)})},{rootMargin:"-60px 0px -70% 0px"});return h.forEach(l=>{const n=document.getElementById(l.id);n&&u.observe(n)}),()=>u.disconnect()},[]),r`<div class="doc-layout">
    <${m} sections=${h} activeId=${i}/>
    <div class="doc-content" id="privacy-rendered-content">
      <span class="doc-version-badge"><i class="fas fa-shield-alt" style="font-size:.7rem"></i> Privacy Policy v2.0 — Effective 18 May 2025</span>
      ${c?r`
        <div class="acceptance-record">
          <h3><i class="fas fa-id-card"></i> Data Subject Record</h3>
          <dl class="ar-grid">
            <div class="ar-item"><dt>Data Subject</dt><dd>${c}</dd></div>
            <div class="ar-item"><dt>Email</dt><dd>${d||"—"}</dd></div>
            <div class="ar-item"><dt>User Type</dt><dd>${e&&e.userType||"—"}</dd></div>
            <div class="ar-item"><dt>Date</dt><dd>${e&&e.currentDate||new Date().toLocaleDateString()}</dd></div>
            <div class="ar-item"><dt>User ID</dt><dd style="color:#94a3b8;font-style:italic">${e&&e.userId||"Assigned after registration"}</dd></div>
          </dl>
        </div>`:null}

      <${a} id="controller" num=${1} title="Data Controller">
        <p>${t} is the data controller responsible for the personal data collected through the ${o} platform. For the purposes of the Nigeria Data Protection Regulation (NDPR) 2019:</p>
        <div class="legal-contact">
          <strong>${t} Data Protection Officer</strong><br/>
          Email: <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a><br/>
          Subject: "Privacy / Data Protection"
        </div>
      <//>

      <${a} id="categories" num=${2} title="Categories of Personal Data Collected">
        <p>Depending on your role${c?r` (registered as <strong>${e&&e.userType||"user"}</strong>)`:null} and usage, ${t} may collect:</p>
        <table class="data-table">
          <thead><tr><th>Category</th><th>Examples</th><th>Applies To</th></tr></thead>
          <tbody>
            <tr><td><strong>Identity Data</strong></td><td>Full name, date of birth, gender, NIN</td><td>All roles</td></tr>
            <tr><td><strong>Contact Data</strong></td><td>Email address, phone number, postal address</td><td>All roles</td></tr>
            <tr><td><strong>Professional Data</strong></td><td>Playing position, club affiliation, agent licence, scout credentials, DCO tier</td><td>Role-dependent</td></tr>
            <tr><td><strong>Identity Verification Metadata</strong></td><td>Challenge-phrase session ID and verification timestamp — no video or image stored</td><td>All registered roles</td></tr>
            <tr><td><strong>Location Data</strong></td><td>GPS coordinates captured during registration and operational check-ins</td><td>Player, Club, Scout, Agent, DCO, Supervisor</td></tr>
            <tr><td><strong>Financial Data</strong></td><td>Transaction records, token history — card and payment details processed by our payment providers, not stored by ${t}</td><td>Paying users</td></tr>
            <tr><td><strong>Performance Data</strong></td><td>Match statistics, heatmaps, match reports, scouting notes</td><td>Players, Clubs</td></tr>
            <tr><td><strong>Technical Data</strong></td><td>IP address, browser type, device information, log data</td><td>All users</td></tr>
            <tr><td><strong>Usage Data</strong></td><td>Pages visited, features used, session duration</td><td>All users</td></tr>
            <tr><td><strong>Legal Acceptance Records</strong></td><td>Rendered Terms & Privacy Policy HTML, document hash, acceptance timestamp, signer details, device info</td><td>All registered users</td></tr>
            <tr><td><strong>Communications Data</strong></td><td>Support tickets, emails, in-app messages</td><td>All users</td></tr>
          </tbody>
        </table>
      <//>

      <${a} id="purposes" num=${3} title="Purposes of Processing">
        <p>${t} processes your personal data for the following purposes:</p>
        <ul>
          <li><strong>Account management:</strong> Creating, maintaining, and managing your account and subscription.</li>
          <li><strong>Identity verification:</strong> Confirming your identity via a secure server challenge at registration to prevent fraudulent account creation.</li>
          <li><strong>Service delivery:</strong> Collecting and presenting match statistics, scouting reports, and performance data.</li>
          <li><strong>Payment processing:</strong> Facilitating token purchases and subscription payments through configured providers, including Flutterwave and OPay Checkout.</li>
          <li><strong>Platform operations:</strong> Assigning DCOs, managing workflow, and coordinating between user roles.</li>
          <li><strong>Legal audit trail:</strong> Storing your accepted agreement (Terms and Privacy Policy) including rendered document, hash, acceptance timestamp, and signer details for legal and regulatory audit purposes.</li>
          <li><strong>Communications:</strong> Sending transactional emails, support responses, and (where consent is given) platform updates.</li>
          <li><strong>Analytics:</strong> Understanding platform usage to improve user experience.</li>
          <li><strong>Legal compliance:</strong> Meeting obligations under Nigerian law and the NDPR.</li>
        </ul>
      <//>

      <${a} id="legal-basis" num=${4} title="Legal Basis for Processing">
        <p>${t} processes your personal data on the following legal bases under the NDPR:</p>
        <ul>
          <li><strong>Contractual necessity:</strong> Processing required to deliver the services you have registered for.</li>
          <li><strong>Legitimate interests:</strong> Platform security, fraud prevention, improving service quality, and maintaining immutable legal acceptance audit trails.</li>
          <li><strong>Legal obligation:</strong> Compliance with Nigerian financial regulations, tax law, data protection law, and regulatory requirements.</li>
          <li><strong>Consent:</strong> Where we process location data and identity verification credentials, we obtain your explicit consent at the point of collection. You may withdraw consent at any time, subject to the limitations described in Section 9.</li>
        </ul>
      <//>

      <${a} id="sharing" num=${5} title="Sharing & Third Parties">
        <p>${t} does not sell your personal data. We may share data with:</p>
        <ul>
          <li><strong>Flutterwave and OPay Checkout:</strong> Our payment processors. Card data is processed by Flutterwave under their PCI-DSS framework. ${t} does not store payment card details.</li>
          <li><strong>Cloud infrastructure providers:</strong> Servers hosting the ${o} platform in compliant cloud environments under data processing agreements.</li>
          <li><strong>Platform stakeholders:</strong> Certain data is shared within the platform between authorised roles as part of the core service (e.g. player statistics visible to scouts).</li>
          <li><strong>Legal authorities:</strong> We may disclose data if required by law or court order in Nigeria.</li>
          <li><strong>Business transfers:</strong> In the event of a merger or acquisition, user data may be transferred with prior notification.</li>
        </ul>
        <p>We do not transfer your personal data to any country outside Nigeria without ensuring appropriate safeguards are in place.</p>
      <//>

      <${a} id="storage" num=${6} title="Storage Locations & Security">
        <p>${t} implements the following security measures to protect your personal data:</p>
        <ul>
          <li>Encrypted data transmission using HTTPS/TLS on all connections.</li>
          <li>Secure storage of passwords using industry-standard hashing (bcrypt).</li>
          <li>Role-based access controls limiting data access to authorised personnel only.</li>
          <li>Regular security reviews and vulnerability assessments.</li>
          <li>Server-side challenge-phrase verification only — no biometric video or image is recorded or stored.</li>
          <li>Immutable acceptance records: once an agreement is stored at registration, it cannot be altered or deleted for the retention period.</li>
        </ul>
        <p>No method of electronic transmission is 100% secure. If you become aware of a security breach, please notify us immediately at <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a>.</p>
        <p>Where data is transferred outside Nigeria, ${t} ensures the receiving organisation provides an adequate level of protection consistent with the NDPR, including standard contractual clauses where required.</p>
      <//>

      <${a} id="retention" num=${7} title="Data Retention">
        <p>We retain your personal data only as long as necessary for the purposes set out in this Policy, unless a longer retention period is required or permitted by Nigerian law.</p>
        <table class="data-table">
          <thead><tr><th>Data Type</th><th>Retention Period</th><th>Basis</th></tr></thead>
          <tbody>
            <tr><td>Identity verification session metadata</td><td>Retained for the life of the account</td><td>Legitimate interests / Legal obligation</td></tr>
            <tr><td>Account / profile data</td><td>Duration of account; deleted within 30 days of verified closure request</td><td>Contractual necessity</td></tr>
            <tr><td>Match statistics & performance data</td><td>Indefinite (forms core platform value)</td><td>Legitimate interests</td></tr>
            <tr><td>Financial records</td><td><strong>7 years</strong></td><td>Nigerian financial law requirements</td></tr>
            <tr><td>GPS coordinates (registration)</td><td>Retained while account active; deleted upon closure</td><td>Consent / Contractual necessity</td></tr>
            <tr><td>Legal acceptance records (rendered HTML, hash)</td><td><strong>7 years</strong> after last account use</td><td>Legal obligation / Legitimate interests</td></tr>
            <tr><td>Support communications</td><td>3 years from last contact</td><td>Legitimate interests</td></tr>
            <tr><td>Log / technical data</td><td>90 days</td><td>Legitimate interests</td></tr>
          </tbody>
        </table>
      <//>

      <${a} id="cookies" num=${8} title="Cookies">
        <p>${t} uses cookies and similar tracking technologies to operate and improve the ${o} platform. We use the following categories:</p>
        <ul>
          <li><strong>Essential cookies:</strong> Required for the platform to function (authentication, session management). Cannot be disabled.</li>
          <li><strong>Functional cookies:</strong> Remember your preferences and settings.</li>
          <li><strong>Analytics cookies:</strong> Help us understand how users interact with the platform.</li>
          <li><strong>Marketing cookies:</strong> Used where you have consented to receive personalised content.</li>
        </ul>
        <p>You can manage your cookie preferences at any time using the preference tool in the banner at the bottom of this page. For full details, see our <a href="/cookies">Cookie Policy</a>.</p>
      <//>

      <${a} id="rights" num=${9} title="Your Rights (NDPR)">
        <p>Under the Nigeria Data Protection Regulation (NDPR) 2019${c?r`, you — <strong>${c}</strong> —`:null} have the following rights:</p>
        <ul>
          <li><strong>Right of access:</strong> Request a copy of the personal data ${t} holds about you.</li>
          <li><strong>Right to rectification:</strong> Request correction of inaccurate or incomplete data.</li>
          <li><strong>Right to erasure:</strong> Request deletion of your data where there is no lawful reason for continued processing. Note: legal acceptance records and financial records must be retained for the periods specified in Section 7.</li>
          <li><strong>Right to data portability:</strong> Receive your data in a structured, machine-readable format.</li>
          <li><strong>Right to object:</strong> Object to processing based on legitimate interests or for direct marketing.</li>
          <li><strong>Right to withdraw consent:</strong> Withdraw consent at any time without affecting prior lawful processing.</li>
          <li><strong>Right to lodge a complaint:</strong> Lodge a complaint with the Nigeria Data Protection Bureau (NDPB) at <a href="https://ndpb.gov.ng" target="_blank" rel="noopener noreferrer">ndpb.gov.ng</a>.</li>
        </ul>
        <p>To exercise any of these rights, contact our DPO at <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a> with the subject "Data Subject Request${d?" — "+d:""}". We will respond within 30 days.</p>
      <//>

      <${a} id="children" num=${10} title="Children">
        <p>${t} does not knowingly collect personal data from individuals under the age of 16 without verified parental or guardian consent. Registration requires confirmation that you meet the eligibility criteria in the Terms of Service.</p>
        <p>If we become aware that a child's data has been collected without appropriate consent, we will take immediate steps to delete such data.</p>
      <//>

      <${a} id="international" num=${11} title="International Transfers">
        <p>If personal data is transferred outside Nigeria, ${t} ensures the receiving country or organisation provides an adequate level of data protection consistent with the NDPR. Where required, we implement appropriate safeguards such as standard contractual clauses approved by the NDPB.</p>
      <//>

      <${a} id="updates" num=${12} title="Policy Updates">
        <p>${t} may update this Privacy Policy periodically to reflect changes in our practices, technology, or legal requirements. We will notify registered users of material changes via email or in-app notification at least <strong>14 days</strong> before changes take effect.</p>
        <p>Continued use of the Service after the effective date of any update constitutes your acceptance of the revised policy.</p>
      <//>

      <${a} id="contact-dpo" num=${13} title="Contact / Data Protection Officer">
        <p>For all privacy-related enquiries, data subject requests, or complaints:</p>
        <div class="legal-contact">
          <strong>${t} Data Protection Officer</strong><br/>
          Email: <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a><br/>
          Subject: "Privacy / Data Protection${d?" — "+d:""}"<br/><br/>
          We aim to respond to all data protection enquiries within <strong>30 days</strong>.
        </div>
      <//>
    </div>
  </div>`}function N(){const[e,i]=p("terms"),[s,o]=p(null);return g(()=>{const t=$();t&&o(t);function c(l){l.data&&l.data.type==="ENEJISTATS_REG_DATA"&&o(l.data.payload)}window.addEventListener("message",c);const d=()=>{const l=location.hash;return l.startsWith("#privacy")||l==="#privacy"?"privacy":"terms"};i(d());const u=()=>i(d());return window.addEventListener("hashchange",u),()=>{window.removeEventListener("message",c),window.removeEventListener("hashchange",u)}},[]),r`
    <${w}/>
    ${s?r`<${P} data=${s}/>`:null}
    <div class="page-hero">
      <div class="inner">
        <h1>Terms of Service & Privacy Policy</h1>
        <p class="meta">Last updated: 18 May 2025 — Version 2.0</p>
        <p class="summary">These documents govern your access to and use of the Enejistats platform and explain how we collect, use, and protect your personal data in accordance with the Nigeria Data Protection Regulation (NDPR) 2019.</p>
      </div>
    </div>
    <div class="tab-bar">
      <button class=${"tab-btn"+(e==="terms"?" active":"")} onClick=${()=>i("terms")}>
        <i class="fas fa-file-contract" style="margin-right:6px"></i>Terms of Service
      </button>
      <button class=${"tab-btn"+(e==="privacy"?" active":"")} onClick=${()=>i("privacy")}>
        <i class="fas fa-shield-alt" style="margin-right:6px"></i>Privacy Policy
      </button>
    </div>
    <div class=${"tab-panel"+(e==="terms"?" active":"")} id="tab-terms">
      <${S} regData=${s}/>
    </div>
    <div class=${"tab-panel"+(e==="privacy"?" active":"")} id="tab-privacy">
      <${T} regData=${s}/>
    </div>
    <${k}/>
    <${C}/>
  `}v(r`<${N}/>`,document.getElementById("app"))})();
