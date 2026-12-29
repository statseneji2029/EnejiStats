// @ts-nocheck
/**
 * EnejiStats — Cookie policy page.
 *
 * Moved from the inline script of templates/cookies.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './cookies.css';

(function() {
  'use strict';
  const { h, render } = preact;
  const { useState, useEffect } = preactHooks;
  const html = htm.bind(h);
  const year = new Date().getFullYear();

  function Header() {
    const [menuOpen, setMenuOpen] = useState(false);
    return html`<header class="site-header">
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
        <button class="hamburger" onClick=${() => setMenuOpen(true)} aria-label="Open menu"><span></span><span></span><span></span></button>
      </div>
      <div class=${'mobile-nav' + (menuOpen ? ' open' : '')}>
        <button class="mobile-nav-close" onClick=${() => setMenuOpen(false)}><i class="fas fa-times"></i></button>
        <a href="/" onClick=${() => setMenuOpen(false)}>Home</a>
        <a href="/about" onClick=${() => setMenuOpen(false)}>About</a>
        <a href="/livescore" onClick=${() => setMenuOpen(false)}>Livescore</a>
        <a href="/pricing" onClick=${() => setMenuOpen(false)}>Pricing</a>
        <a href="/contact" onClick=${() => setMenuOpen(false)}>Contact</a>
        <a href="/register" style="color:var(--primary);font-weight:700" onClick=${() => setMenuOpen(false)}>Register / Sign In</a>
      </div>
    </header>`;
  }

  function Footer() {
    return html`<footer class="site-footer">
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
        <span>© ${year} Enejistats. All rights reserved.</span>
        <span><a href="/terms-privacy">Terms</a> · <a href="/privacy-terms">Privacy</a> · <a href="/cookies">Cookies</a></span>
      </div>
    </footer>`;
  }

  function CookieBanner({ onManage }) {
    const [visible, setVisible] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [prefs, setPrefs] = useState({ functional: true, analytics: false, marketing: false });
    useEffect(() => { if (!localStorage.getItem('enejistats_cookie_consent')) setVisible(true); }, []);
    function acceptAll() { localStorage.setItem('enejistats_cookie_consent', JSON.stringify({ essential:true,functional:true,analytics:true,marketing:true })); setVisible(false); }
    function rejectNonEssential() { localStorage.setItem('enejistats_cookie_consent', JSON.stringify({ essential:true,functional:false,analytics:false,marketing:false })); setVisible(false); }
    function savePrefs() { localStorage.setItem('enejistats_cookie_consent', JSON.stringify({ essential:true,...prefs })); setVisible(false); setModalOpen(false); }
    const CATS = [
      {key:'essential',label:'Essential Cookies',desc:'Required for site function.',locked:true},
      {key:'functional',label:'Functional Cookies',desc:'Remember preferences.'},
      {key:'analytics',label:'Analytics Cookies',desc:'Understand site usage.'},
      {key:'marketing',label:'Marketing Cookies',desc:'Relevant advertisements.'}
    ];
    const Modal = () => html`<div class="modal-overlay" onClick=${e=>e.target===e.currentTarget&&setModalOpen(false)}>
      <div class="modal-box" role="dialog" aria-modal="true">
        <h3>Manage Cookie Preferences</h3>
        ${CATS.map(c => html`<div class="pref-row" key=${c.key}>
          <div><label for=${'ck-'+c.key}>${c.label}</label><span>${c.desc}</span></div>
          <label class="toggle-switch">
            <input id=${'ck-'+c.key} type="checkbox" checked=${c.locked||prefs[c.key]} disabled=${c.locked}
              onChange=${e=>!c.locked&&setPrefs(p=>({...p,[c.key]:e.target.checked}))}/>
            <span class="toggle-slider"></span>
          </label>
        </div>`)}
        <div class="modal-actions">
          <button class="btn-reject-all" onClick=${rejectNonEssential}>Reject All</button>
          <button class="btn-save-pref" onClick=${savePrefs}>Save Preferences</button>
        </div>
      </div>
    </div>`;
    return html`
      ${modalOpen && html`<${Modal}/>`}
      ${visible && html`<div class="cookie-banner">
        <div class="cookie-inner">
          <p class="cookie-text">We use cookies. See our <a href="/cookies">Cookie Policy</a> and <a href="/privacy-terms">Privacy Policy</a>.</p>
          <div class="cookie-actions">
            <button class="cookie-btn manage" onClick=${()=>setModalOpen(true)}>Manage preferences</button>
            <button class="cookie-btn reject" onClick=${rejectNonEssential}>Reject non-essential</button>
            <button class="cookie-btn accept" onClick=${acceptAll}>Accept all</button>
          </div>
        </div>
      </div>`}`;
  }

  const SECTIONS = [
    { id: 'what-are', title: 'What Are Cookies?', num: 1 },
    { id: 'categories', title: 'Categories of Cookies We Use', num: 2 },
    { id: 'specific', title: 'Specific Cookies Table', num: 3 },
    { id: 'managing', title: 'Managing Your Preferences', num: 4 },
    { id: 'third-party', title: 'Third-Party Cookies', num: 5 },
    { id: 'updates', title: 'Policy Updates', num: 6 },
    { id: 'contact', title: 'Contact', num: 7 }
  ];

  const COOKIE_DETAILS = [
    { name: 'enejistats_token', category: 'Essential', purpose: 'Stores your authentication token for the current session.', duration: 'Session / 30 days (if "Remember me" is checked)', provider: 'Enejistats' },
    { name: 'enejistats_role', category: 'Essential', purpose: 'Stores your user role for correct dashboard routing.', duration: 'Session / 30 days', provider: 'Enejistats' },
    { name: 'enejistats_user_id', category: 'Essential', purpose: 'Stores your user identifier for API calls.', duration: 'Session / 30 days', provider: 'Enejistats' },
    { name: 'enejistats_name', category: 'Essential', purpose: 'Stores your display name for the dashboard header.', duration: 'Session / 30 days', provider: 'Enejistats' },
    { name: 'enejistats_avatar', category: 'Functional', purpose: 'Stores your profile avatar URL for quick display.', duration: 'Session / 30 days', provider: 'Enejistats' },
    { name: 'enejistats_cookie_consent', category: 'Essential', purpose: 'Stores your cookie consent preferences.', duration: '12 months', provider: 'Enejistats' },
    { name: 'enejistats_remember', category: 'Functional', purpose: 'Indicates whether extended token persistence is enabled.', duration: '30 days', provider: 'Enejistats' },
    { name: '_flw_*', category: 'Essential', purpose: 'Payment session cookies used by configured payment providers during checkout.', duration: 'Session', provider: 'Flutterwave' },
    { name: '_ga, _gid', category: 'Analytics', purpose: 'Google Analytics cookies used to track site usage and performance (if analytics consent is granted).', duration: '2 years / 24 hours', provider: 'Google (third party)' },
    { name: 'fbp, _fbp', category: 'Marketing', purpose: 'Facebook Pixel cookies for marketing attribution (if marketing consent is granted).', duration: '90 days', provider: 'Meta (third party)' }
  ];

  const CAT_BADGES = {
    Essential: { bg: '#eff6ff', color: '#1d4ed8' },
    Functional: { bg: '#f0fdf4', color: '#15803d' },
    Analytics: { bg: '#fff7ed', color: '#c2410c' },
    Marketing: { bg: '#fdf4ff', color: '#7e22ce' }
  };

  function Section({ id, num, title, children }) {
    return html`<section id=${id}>
      <h2>
        <span class="num">${num}</span>${title}
        <a href=${'#' + id} class="anchor-link"><i class="fas fa-link"></i></a>
      </h2>
      ${children}
    </section>`;
  }

  function TOC({ activeId }) {
    return html`<nav class="toc" aria-label="Table of contents">
      <h3>Contents</h3>
      <ol>
        ${SECTIONS.map(s => html`<li key=${s.id}><a href=${'#'+s.id} class=${activeId===s.id?'active':''}>${s.title}</a></li>`)}
      </ol>
    </nav>`;
  }

  function App() {
    const [activeId, setActiveId] = useState('');
    const [manageModal, setManageModal] = useState(false);
    useEffect(() => {
      const observer = new IntersectionObserver(entries => {
        entries.forEach(e => { if (e.isIntersecting) setActiveId(e.target.id); });
      }, { rootMargin: '-60px 0px -70% 0px' });
      SECTIONS.forEach(s => { const el = document.getElementById(s.id); if (el) observer.observe(el); });
      return () => observer.disconnect();
    }, []);

    return html`
      <${Header} />
      <div class="page-hero">
        <div class="inner">
          <h1>Cookie Policy</h1>
          <p class="meta">Last updated: 18 May 2025</p>
          <p class="summary">This policy explains how Enejistats uses cookies and similar tracking technologies, and how you can manage your preferences.</p>
        </div>
      </div>
      <div class="doc-layout">
        <${TOC} activeId=${activeId} />
        <div class="doc-content">

          <${Section} id="what-are" num=${1} title="What Are Cookies?">
            <p>Cookies are small text files placed on your device when you visit a website. They allow the website to recognise your device on subsequent visits, remember your preferences, and provide a more personalised experience.</p>
            <p>Similar technologies include:</p>
            <ul>
              <li><strong>localStorage / sessionStorage:</strong> Browser-based key-value stores used by Enejistats to securely persist your authentication token and preferences within the browser tab or session.</li>
              <li><strong>Web beacons:</strong> Tiny image files embedded in pages or emails used by analytics and marketing partners to track interactions.</li>
              <li><strong>Pixels:</strong> Script-based tracking tools used for conversion attribution by third-party advertising platforms.</li>
            </ul>
            <p>Cookies can be "session" cookies (deleted when you close your browser) or "persistent" cookies (remain on your device for a set period). They can be set by Enejistats directly ("first-party") or by third-party services we use.</p>
          <//>

          <${Section} id="categories" num=${2} title="Categories of Cookies We Use">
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

          <${Section} id="specific" num=${3} title="Specific Cookies Table">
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
                  ${COOKIE_DETAILS.map((c, i) => html`<tr key=${i}>
                    <td><code style="font-size:0.82rem;background:#f1f5f9;padding:0.1rem 0.4rem;border-radius:4px">${c.name}</code></td>
                    <td><span style=${'background:' + (CAT_BADGES[c.category]?.bg||'#f1f5f9') + ';color:' + (CAT_BADGES[c.category]?.color||'#475569') + ';font-size:0.72rem;font-weight:700;padding:0.15rem 0.5rem;border-radius:20px;white-space:nowrap'}>${c.category}</span></td>
                    <td style="font-size:0.84rem">${c.purpose}</td>
                    <td style="font-size:0.82rem;white-space:nowrap">${c.duration}</td>
                    <td style="font-size:0.82rem">${c.provider}</td>
                  </tr>`)}
                </tbody>
              </table>
            </div>
          <//>

          <${Section} id="managing" num=${4} title="Managing Your Preferences">
            <p>You have full control over non-essential cookies. You can manage your preferences in the following ways:</p>
            <ul>
              <li><strong>Cookie consent banner:</strong> When you first visit Enejistats, a banner allows you to accept all, reject non-essential, or customise your preferences.</li>
              <li><strong>Preference manager:</strong> Click the button below at any time to review and update your cookie settings.</li>
              <li><strong>Browser settings:</strong> Most browsers allow you to block or delete cookies. Note that blocking essential cookies will prevent you from logging in. See your browser's help documentation for instructions.</li>
              <li><strong>Opt-out links:</strong> For Google Analytics, visit <a href="https://tools.google.com/dlpage/gaoptout" target="_blank" rel="noopener">tools.google.com/dlpage/gaoptout</a>. For Facebook, visit <a href="https://www.facebook.com/settings/?tab=ads" target="_blank" rel="noopener">facebook.com/settings/?tab=ads</a>.</li>
            </ul>
            <button class="manage-btn" onClick=${() => {
              localStorage.removeItem('enejistats_cookie_consent');
              window.location.reload();
            }}>
              <i class="fas fa-sliders"></i> Open Cookie Preferences
            </button>
          <//>

          <${Section} id="third-party" num=${5} title="Third-Party Cookies">
            <p>Enejistats integrates with third-party services that may place their own cookies on your device:</p>
            <ul>
              <li><strong>Flutterwave and OPay Checkout:</strong> Our payment processors may set essential cookies during the hosted checkout flow to maintain session integrity and prevent fraud. These are required for payment processing and cannot be disabled.</li>
              <li><strong>Google Analytics:</strong> If analytics consent is granted, Google Analytics collects aggregated, anonymised usage data. Google may combine this with data from other Google services. See <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google's Privacy Policy</a>.</li>
              <li><strong>Meta (Facebook) Pixel:</strong> If marketing consent is granted, the Facebook Pixel may be used for advertising attribution. See <a href="https://www.facebook.com/privacy/policy" target="_blank" rel="noopener">Meta's Privacy Policy</a>.</li>
            </ul>
            <p>Enejistats does not control the cookies set by these third parties. We recommend reviewing their respective privacy policies for more information.</p>
          <//>

          <${Section} id="updates" num=${6} title="Policy Updates">
            <p>Enejistats may update this Cookie Policy from time to time to reflect changes in technology, law, or our practices. The "Last updated" date at the top of this page indicates when the policy was most recently revised.</p>
            <p>If we make material changes, we will notify you via the cookie banner or by email where required. Continued use of the platform after the effective date constitutes acceptance of the updated policy.</p>
          <//>

          <${Section} id="contact" num=${7} title="Contact">
            <p>If you have questions about our use of cookies or wish to exercise your rights regarding cookie-related data:</p>
            <div class="legal-contact">
              <strong>Enejistats Data Protection Officer</strong><br/>
              Email: <a href="mailto:enejistats@gmail.com">enejistats@gmail.com</a><br/>
              Subject: "Cookie Policy Enquiry"
            </div>
          <//>

        </div>
      </div>
      <${Footer} />
      <${CookieBanner} />`;
  }

  render(html`<${App} />`, document.getElementById('app'));
})();
