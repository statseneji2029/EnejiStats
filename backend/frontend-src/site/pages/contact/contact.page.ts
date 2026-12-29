// @ts-nocheck
/**
 * EnejiStats — Contact page.
 *
 * Moved from the inline script of templates/contact.html into the Vite build: the page logic is
 * unchanged, but it is now bundled and content-hashed, and no library is loaded from a CDN.
 * Mounted by frontend-src/site/index.ts into the server-rendered shell (#app).
 */
import * as preact from 'preact';
import * as preactHooks from 'preact/hooks';
import htm from 'htm';
import './contact.css';

(function(){
  'use strict';
  const {h,render}=preact;
  const {useState,useEffect,useCallback}=preactHooks;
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
          <a href="/leaderboard">Leaderboard</a>
          <a href="/competitions">Competitions & Trials</a>
          <a href="/pricing">Pricing</a>
          <a href="/contact" class="active">Contact</a>
          <a href="/register" class="btn-nav">Register / Sign In</a>
        </nav>
        <button class="hamburger" onClick=${()=>setOpen(true)}><span/><span/><span/></button>
      </div>
      <div class=${'mobile-nav'+(open?' open':'')}>
        <div class="mobile-nav-top"><${Logo}/><button class="close-btn" onClick=${()=>setOpen(false)}><i class="fas fa-times"/></button></div>
        <a href="/" onClick=${()=>setOpen(false)}>Home</a>
        <a href="/about" onClick=${()=>setOpen(false)}>About</a>
        <a href="/livescore" onClick=${()=>setOpen(false)}>Livescore</a>
        <a href="/leaderboard" onClick=${()=>setOpen(false)}>Leaderboard</a>
        <a href="/competitions" onClick=${()=>setOpen(false)}>Competitions & Trials</a>
        <a href="/pricing" onClick=${()=>setOpen(false)}>Pricing</a>
        <a href="/contact" class="active" onClick=${()=>setOpen(false)}>Contact</a>
        <a href="/register" style="color:var(--gold);font-weight:700" onClick=${()=>setOpen(false)}>Register / Sign In</a>
      </div>
    </header>`;
  }

  function Footer(){
    return html`<footer class="site-footer">
      <div class="footer-grid">
        <div class="footer-col">
          <${Logo}/>
          <p style="margin-top:0.75rem">Nigeria's trusted football data platform. Built in Nigeria. Designed for African football.</p>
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
          <li><a href="/register?role=agent">Agent Programme</a></li>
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

  const SUBJECTS=['General Inquiry','Technical Support','Account Issue','Partnership / Listing','Data Dispute','Press Enquiry','Other'];
  const FAQ_ITEMS=[
    {q:'How do I create an account?',a:'Click "Register / Sign In" in the top navigation and complete the registration form for your role (Player, Club, Scout, or Agent).'},
    {q:'How do I request a match stats report?',a:'Log in to your dashboard, go to "Stat Requests", and submit the match details. A Data Collection Officer will be assigned within 24 hours.'},
    {q:'What happens if no DCO is assigned within 24 hours?',a:'Your tokens are automatically refunded if no Data Collection Officer is assigned within 24 hours or if the request is declined.'},
    {q:'How are stats verified?',a:'All stats collected by our DCOs are reviewed and approved by a Supervisor before appearing on your profile. This ensures 100% accuracy.'},
    {q:'Is my payment information secure?',a:'Yes. Payments are processed through configured third-party gateways, including Flutterwave and OPay Checkout. Provider-specific security and payment processing terms apply. We never store your card details.'},
  ];

  function App(){
    const [menuOpen,setMenuOpen]=useState(false);
    const [formData,setFormData]=useState({fullName:'',email:'',phone:'',subject:'',accountId:'',message:'',replyMethod:'Email',honeypot:''});
    const [file,setFile]=useState(null);
    const [errors,setErrors]=useState({});
    const [submitting,setSubmitting]=useState(false);
    const [success,setSuccess]=useState(null);
    const [toasts,setToasts]=useState([]);
    const [openFaq,setOpenFaq]=useState(null);

    useEffect(()=>{
      const params=new URLSearchParams(window.location.search);
      const sub=params.get('subject');
      if(sub)setFormData(f=>({...f,subject:sub==='event-listing'?'Partnership / Listing':sub}));
    },[]);

    const addToast=(message,type='info')=>{
      const id=Date.now();
      setToasts(t=>[...t,{id,message,type}]);
      setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)),4000);
    };

    const validate=()=>{
      const e={};
      if(!formData.fullName.trim())e.fullName='Full name is required';
      if(!formData.email.trim()||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email))e.email='Valid email is required';
      if(!formData.subject)e.subject='Please select a subject';
      if(!formData.message.trim())e.message='Message is required';
      else if(formData.message.length>2000)e.message='Message must be under 2000 characters';
      setErrors(e);
      return Object.keys(e).length===0;
    };

    const handleChange=e=>{
      const {name,value}=e.target;
      setFormData(f=>({...f,[name]:value}));
      if(errors[name])setErrors(er=>{const n={...er};delete n[name];return n;});
    };

    const handleFile=e=>{
      const f=e.target.files[0];
      if(f){
        if(f.size>5*1024*1024){addToast('File must be ≤ 5MB','error');e.target.value='';return;}
        if(!['image/png','image/jpeg','application/pdf'].includes(f.type)){addToast('Only PNG, JPG or PDF allowed','error');e.target.value='';return;}
        setFile(f);
      }
    };

    const handleSubmit=async e=>{
      e.preventDefault();
      if(!validate()||formData.honeypot)return;
      setSubmitting(true);
      try{
        const fd=new FormData();
        Object.keys(formData).forEach(k=>{if(k!=='honeypot')fd.append(k,formData[k]);});
        if(file)fd.append('attachment',file);
        const res=await fetch('/api/public/contact',{method:'POST',body:fd});
        const json=await res.json();
        if(res.ok){
          setSuccess(json.referenceId||Math.random().toString(36).substr(2,9).toUpperCase());
          setFormData({fullName:'',email:'',phone:'',subject:'',accountId:'',message:'',replyMethod:'Email',honeypot:''});
          setFile(null);
          window.scrollTo({top:0,behavior:'smooth'});
        }else{
          addToast(json.message||'Something went wrong. Please try again.','error');
        }
      }catch(err){
        addToast('Network error. Please check your connection.','error');
      }finally{setSubmitting(false);}
    };

    return html`<div>
      <${Header}/>
      <div class="toast-container">
        ${toasts.map(t=>html`<div key=${t.id} class=${'toast '+t.type}><i class=${'fas '+(t.type==='success'?'fa-check-circle':'fa-info-circle')}/> ${t.message}</div>`)}
      </div>

      <section class="hero">
        <h1><i class="fas fa-envelope-open-text"/> Get in Touch</h1>
        <p>We typically reply within 24 hours on business days.</p>
      </section>

      <main class="main-content">
        <div class="container contact-grid">
          <!-- FORM -->
          <div class="card">
            <div class="card-title"><i class="fas fa-paper-plane" style="color:var(--gold)"/> Send a Message</div>
            ${success?html`<div class="success-msg">
              <i class="fas fa-check-circle"/>
              <h3>Message Sent!</h3>
              <p>Your reference number is <strong>#${success}</strong>. We'll reply within 24 hours.</p>
            </div>`:null}
            <form onSubmit=${handleSubmit} novalidate>
              <div class="form-row">
                <div class="form-group">
                  <label>Full Name *</label>
                  <input class=${'form-control'+(errors.fullName?' error':'')} name="fullName" value=${formData.fullName} onInput=${handleChange} placeholder="Your full name"/>
                  ${errors.fullName&&html`<div class="error-msg">${errors.fullName}</div>`}
                </div>
                <div class="form-group">
                  <label>Email *</label>
                  <input class=${'form-control'+(errors.email?' error':'')} type="email" name="email" value=${formData.email} onInput=${handleChange} placeholder="you@example.com"/>
                  ${errors.email&&html`<div class="error-msg">${errors.email}</div>`}
                </div>
              </div>
              <div class="form-row">
                <div class="form-group">
                  <label>Phone (Optional)</label>
                  <input class="form-control" type="tel" name="phone" value=${formData.phone} onInput=${handleChange} placeholder="+234 800 000 0000"/>
                </div>
                <div class="form-group">
                  <label>Account ID (Optional)</label>
                  <input class="form-control" name="accountId" value=${formData.accountId} onInput=${handleChange} placeholder="ES-00001 or CL-0001"/>
                </div>
              </div>
              <div class="form-group">
                <label>Subject *</label>
                <select class=${'form-control'+(errors.subject?' error':'')} name="subject" value=${formData.subject} onChange=${handleChange}>
                  <option value="">Select a subject…</option>
                  ${SUBJECTS.map(s=>html`<option key=${s} value=${s}>${s}</option>`)}
                </select>
                ${errors.subject&&html`<div class="error-msg">${errors.subject}</div>`}
              </div>
              <div class="form-group">
                <label>Message *</label>
                <textarea class=${'form-control'+(errors.message?' error':'')} name="message" rows="5" value=${formData.message} onInput=${handleChange} placeholder="Describe your issue or enquiry in detail…"></textarea>
                <div class="char-counter">${formData.message.length}/2000</div>
                ${errors.message&&html`<div class="error-msg">${errors.message}</div>`}
              </div>
              <div class="form-group">
                <label>Preferred Reply Method</label>
                <div class="radio-group">
                  ${['Email','WhatsApp','Phone'].map(m=>html`<label key=${m} class="radio-item">
                    <input type="radio" name="replyMethod" value=${m} checked=${formData.replyMethod===m} onChange=${handleChange}/>
                    ${m}
                  </label>`)}
                </div>
              </div>
              <div class="form-group">
                <label>Attachment (Optional — PNG, JPG, PDF · max 5MB)</label>
                <input class="form-control" type="file" accept=".png,.jpg,.jpeg,.pdf" onChange=${handleFile}/>
              </div>
              <!-- Honeypot -->
              <input name="honeypot" value=${formData.honeypot} onInput=${handleChange} style="display:none" tabIndex="-1" autoComplete="off"/>
              <button class="btn-submit" type="submit" disabled=${submitting}>
                ${submitting?html`<i class="fas fa-spinner fa-spin"/> Sending…`:'Send Message'}
              </button>
            </form>
          </div>

          <!-- INFO -->
          <div>
            <div class="card" style="margin-bottom:1.5rem">
              <div class="card-title"><i class="fas fa-circle-info" style="color:var(--gold)"/> Contact Info</div>
              <div class="info-item">
                <i class="fas fa-envelope"/>
                <div><div class="info-label">Email</div><div class="info-value"><a href="mailto:enejistats@gmail.com" style="color:var(--gold)">enejistats@gmail.com</a></div></div>
              </div>
              <div class="info-item">
                <i class="fas fa-location-dot"/>
                <div><div class="info-label">Location</div><div class="info-value">Lagos, Nigeria</div></div>
              </div>
              <div class="info-item">
                <i class="fas fa-clock"/>
                <div><div class="info-label">Business Hours</div><div class="info-value">Mon–Fri · 9am–6pm WAT</div></div>
              </div>
              <div class="info-item">
                <i class="fas fa-reply"/>
                <div><div class="info-label">Response Time</div><div class="info-value">Within 24 hours</div></div>
              </div>
              <div class="social-row">
                <a href="#" class="social-btn" aria-label="Twitter/X"><i class="fab fa-x-twitter"/></a>
                <a href="#" class="social-btn" aria-label="Facebook"><i class="fab fa-facebook-f"/></a>
                <a href="#" class="social-btn" aria-label="Instagram"><i class="fab fa-instagram"/></a>
                <a href="#" class="social-btn" aria-label="LinkedIn"><i class="fab fa-linkedin-in"/></a>
                <a href="#" class="social-btn" aria-label="YouTube"><i class="fab fa-youtube"/></a>
              </div>
            </div>
          </div>
        </div>
      </main>

      <!-- SUPPORT CATEGORIES -->
      <section class="support-section">
        <div class="container">
          <h2 class="section-title">How Can We Help?</h2>
          <p class="section-sub">Select a category to pre-fill your message subject</p>
          <div class="categories-grid">
            ${[
              {icon:'fa-life-ring',title:'General Support',desc:'Account help',sub:'General Inquiry'},
              {icon:'fa-bug',title:'Technical Issue',desc:'Bug or error',sub:'Technical Support'},
              {icon:'fa-user-lock',title:'Account Issue',desc:'Login or access',sub:'Account Issue'},
              {icon:'fa-handshake',title:'Partnership',desc:'List an event',sub:'Partnership / Listing'},
              {icon:'fa-file-circle-question',title:'Data Dispute',desc:'Incorrect stats',sub:'Data Dispute'},
              {icon:'fa-newspaper',title:'Press',desc:'Media enquiry',sub:'Press Enquiry'},
            ].map(c=>html`<div key=${c.sub} class="cat-card" onClick=${()=>setFormData(f=>({...f,subject:c.sub}))}>
              <i class=${'fas '+c.icon}/>
              <h4>${c.title}</h4>
              <p>${c.desc}</p>
            </div>`)}
          </div>
        </div>
      </section>

      <!-- FAQ -->
      <section class="faq-section">
        <div class="container">
          <h2 class="section-title">Frequently Asked Questions</h2>
          <div class="faq-list">
            ${FAQ_ITEMS.map((f,i)=>html`<div key=${i} class="faq-item">
              <button class=${'faq-q'+(openFaq===i?' open':'')} onClick=${()=>setOpenFaq(openFaq===i?null:i)}>
                ${f.q}<i class=${'fas '+(openFaq===i?'fa-chevron-up':'fa-chevron-down')}/>
              </button>
              <div class=${'faq-a'+(openFaq===i?' open':'')}>
                ${f.a}
              </div>
            </div>`)}
          </div>
        </div>
      </section>

      <${Footer}/>
    </div>`;
  }

  render(html`<${App}/>`,document.getElementById('app'));
})();
