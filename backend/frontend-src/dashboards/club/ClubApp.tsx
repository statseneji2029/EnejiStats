/**
 * ClubApp — layout shell and internal router for the club dashboard.
 *
 * Responsibilities: restore the session, load live data, render the header,
 * sidebar and tab bar, and lazy-load each tab as its own chunk. Stats, Match
 * Centre and the matchday lineup manager are native tabs — there are no
 * iframes — and all of them read the same data store.
 * Access is enforced by the FastAPI routes; the checks here only decide
 * where to send the visitor.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, redirectToLogin } from './api';
import BrandMark from './components/BrandMark';
import EmptyState from './components/EmptyState';
import EnejiLoader from './components/EnejiLoader';
import type { PaymentResume, PaymentWizardProps } from './components/PaymentWizard';
import { ToastContainer, useToast } from './components/Toast';
import { badgeFallback, clubBadge, clubLevel, clubLevelRaw, clubName, imageFallback } from './lib/format';
import { DashboardContext, SCOPE_LABELS, useClubDashboard, type DashboardContextValue, type MatchCentreRoute } from './state/useClubDashboard';
import type { MatchCentreView, PaymentKind, TabId } from './types';
import ThemeToggle from './components/ThemeToggle';
import DeadlineCenter from './components/DeadlineCenter';
import { useClubDeadlines } from './lib/deadlines';

interface TabDef { id: TabId; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; scope: 'core' | 'stats' | 'mc'; }

const TABS: TabDef[] = [
  { id: 'profile', label: 'Club Profile', icon: 'fa-shield-halved', scope: 'core', load: () => import('./tabs/ProfileTab') },
  { id: 'stats', label: 'Stats', icon: 'fa-chart-bar', scope: 'stats', load: () => import('./tabs/StatsTab') },
  { id: 'squad', label: 'Squad', icon: 'fa-users', scope: 'core', load: () => import('./tabs/SquadTab') },
  { id: 'match-centre', label: 'Match Centre', icon: 'fa-futbol', scope: 'mc', load: () => import('./tabs/MatchCentreTab') },
  { id: 'tokens', label: 'Tokens', icon: 'fa-coins', scope: 'core', load: () => import('./tabs/TokensTab') },
  { id: 'media', label: 'Media', icon: 'fa-photo-video', scope: 'core', load: () => import('./tabs/MediaTab') },
  { id: 'notifications', label: 'Notifications', icon: 'fa-bell', scope: 'core', load: () => import('./tabs/NotificationsTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', scope: 'core', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const SCOPE_CLASS = { core: 'cd-core', stats: 'cd-stats', mc: 'cd-mc' } as const;
const MC_VIEWS: MatchCentreView[] = ['stats-tracking', 'match-requests', 'matchday-lineup', 'competitions'];
const INACTIVITY_MS = 15 * 60 * 1000;

const urlParams = () => new URLSearchParams(window.location.search);
const tabFromUrl = (): TabId => {
  const value = urlParams().get('tab') || window.location.hash.replace(/^#/, '');
  return (TAB_IDS as string[]).includes(value) ? (value as TabId) : 'profile';
};
const routeFromUrl = (): MatchCentreRoute => {
  const params = urlParams();
  const view = params.get('view') || '';
  return { view: (MC_VIEWS as string[]).includes(view) ? (view as MatchCentreView) : 'stats-tracking', matchId: params.get('match_id') || undefined, nonce: 0 };
};

/** Loads a tab's chunk on first use and reports loading / failure honestly. */
function LazyTab({ tab, active }: { tab: TabDef; active: boolean }) {
  const [state, setState] = useState<{ Component: ComponentType<any> | null; error: boolean }>({ Component: null, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ Component: null, error: false });
    tab.load()
      .then((module) => { if (live) setState({ Component: module.default, error: false }); })
      .catch(() => { if (live) setState({ Component: null, error: true }); });
    return () => { live = false; };
  }, [tab, attempt]);

  if (state.error) {
    return <div class="cd-core"><div class="card"><EmptyState tone="error" title={`${tab.label} could not be loaded`} hint="Check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} /></div></div>;
  }
  if (!state.Component) return <EnejiLoader label={`Loading ${tab.label}…`} />;
  const Component = state.Component;
  return <Component active={active} />;
}

export default function ClubApp() {
  const { toasts, addToast, removeToast } = useToast();
  const [auth, setAuth] = useState<{ state: 'checking' | 'ready' | 'error'; uid: string | null; message?: string }>({ state: 'checking', uid: null });
  const [authAttempt, setAuthAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState<TabId>(tabFromUrl);
  const [visited, setVisited] = useState<TabId[]>(() => [tabFromUrl()]);
  const [requestedSubTab, setRequestedSubTab] = useState<string | null>(null);
  const [matchCentreRoute, setMatchCentreRoute] = useState<MatchCentreRoute>(routeFromUrl);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [wizard, setWizard] = useState<PaymentKind | null>(null);
  /** Set when the wizard continues a payment that was started earlier (Payments in progress). */
  const [wizardResume, setWizardResume] = useState<PaymentResume | null>(null);
  const failureShown = useRef(false);
  const knownNotifications = useRef<Set<string> | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  const store = useClubDashboard(auth.uid);
  const { data, status, failed, reload } = store;
  const club = data.club;

  /* ── Session ─────────────────────────────────────────────── */
  useEffect(() => {
    const controller = new AbortController();
    setAuth({ state: 'checking', uid: null });
    authApi.me(controller.signal)
      .then((me) => {
        const uid = me?.club_id || me?.user_id || me?._id;
        if (!uid || String(me.role || '').toLowerCase() !== 'club') { redirectToLogin(); return; }
        setAuth({ state: 'ready', uid: String(uid) });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) { redirectToLogin(); return; }
        setAuth({ state: 'error', uid: null, message: error instanceof ApiError ? error.message : 'The EnejiStats server could not be reached.' });
      });
    return () => controller.abort();
  }, [authAttempt]);

  // A page restored from the back/forward cache must not show a signed-out session.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) authApi.me().catch((error) => { if (isAuthError(error)) redirectToLogin(); });
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const logout = useCallback(async () => {
    try { await authApi.logout(); } catch { /* the session is cleared locally either way */ }
    redirectToLogin();
  }, []);

  // Sign out after 15 minutes without interaction.
  useEffect(() => {
    if (auth.state !== 'ready') return undefined;
    let timer = 0;
    const reset = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { void logout(); }, INACTIVITY_MS); };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((name) => window.addEventListener(name, reset, { passive: true }));
    reset();
    return () => { window.clearTimeout(timer); events.forEach((name) => window.removeEventListener(name, reset)); };
  }, [auth.state, logout]);

  /* ── Navigation ──────────────────────────────────────────── */
  const writeUrl = (tab: TabId, route?: MatchCentreRoute) => {
    const url = new URL(window.location.href);
    if (tab === 'profile') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    url.searchParams.delete('view');
    url.searchParams.delete('match_id');
    url.searchParams.delete('club_id');
    if (tab === 'match-centre' && route) {
      url.searchParams.set('view', route.view);
      if (route.matchId) url.searchParams.set('match_id', route.matchId);
    }
    url.hash = '';
    window.history.replaceState(null, '', url);
  };

  const goTab = useCallback((tab: TabId, subTab?: string) => {
    setActiveTab(tab);
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    setRequestedSubTab(subTab ?? null);
    setSidebarOpen(false);
    writeUrl(tab);
    window.scrollTo({ top: 0 });
  }, []);

  const openMatchCentre = useCallback((view: MatchCentreView, matchId?: string) => {
    const tab: TabId = 'match-centre';
    setMatchCentreRoute((current) => {
      const next = { view, matchId, nonce: current.nonce + 1 };
      writeUrl(tab, next);
      return next;
    });
    setActiveTab(tab);
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    setRequestedSubTab(null);
    setSidebarOpen(false);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setSidebarOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  /* ── Derived display values ──────────────────────────────── */
  const name = clubName(club);
  const level = clubLevel(club);
  const badge = clubBadge(club);
  const tokenBalance = data.tokens.balance ?? 0;
  const tokenLocked = data.tokens.locked ?? 0;
  const unreadCount = data.notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const label = TABS.find((tab) => tab.id === activeTab)?.label || 'Dashboard';
    document.title = club ? `${name} — ${label} | EnejiStats` : 'Club Dashboard | EnejiStats';
  }, [activeTab, name, club]);

  // Tell the club exactly which sections could not be loaded.
  useEffect(() => {
    if (status !== 'ready' || !failed.length || failureShown.current) return;
    failureShown.current = true;
    addToast(`Some sections could not be loaded: ${failed.map((scope) => SCOPE_LABELS[scope]).join(', ')}.`, 'warning', 7000);
  }, [status, failed, addToast]);

  // A notification that arrives while the dashboard is open (a player's stats request, the other
  // club's answer, a published result …) is announced once, wherever the club currently is.
  useEffect(() => {
    if (status !== 'ready') return;
    const ids = data.notifications.map((n) => String(n._id || n.id || ''));
    if (!knownNotifications.current) { knownNotifications.current = new Set(ids); return; }
    const fresh = data.notifications.filter((n) => !n.read && !knownNotifications.current!.has(String(n._id || n.id || '')));
    ids.forEach((id) => knownNotifications.current!.add(id));
    if (!fresh.length) return;
    const first = fresh[0];
    const text = String(first.title || first.message || first.body || 'New notification');
    addToast(fresh.length > 1 ? `${fresh.length} new notifications. Latest: ${text}` : text, 'info', 7000);
  }, [status, data.notifications, addToast]);

  const openWizard = useCallback((kind: PaymentKind, resume?: PaymentResume) => { setSidebarOpen(false); setWizardResume(resume ?? null); setWizard(kind); }, []);

  // The payment wizard is only downloaded when the club opens it.
  const [Wizard, setWizardComponent] = useState<ComponentType<PaymentWizardProps> | null>(null);
  useEffect(() => {
    if (!wizard || Wizard) return;
    let live = true;
    import('./components/PaymentWizard')
      .then((module) => { if (live) setWizardComponent(() => module.default); })
      .catch(() => { if (live) { setWizard(null); addToast('The payment window could not be opened. Check your connection and try again.', 'error'); } });
    return () => { live = false; };
  }, [wizard, Wizard, addToast]);

  const deadlines = useClubDeadlines(data, goTab);

  const context = useMemo<DashboardContextValue | null>(() => (auth.uid ? {
    ...store, uid: auth.uid, toast: addToast, goTab, requestedSubTab, openMatchCentre, matchCentreRoute, openWizard, logout: () => { void logout(); },
  } : null), [store, auth.uid, addToast, goTab, requestedSubTab, openMatchCentre, matchCentreRoute, openWizard, logout]);

  /* ── Blocking states ─────────────────────────────────────── */
  if (auth.state === 'checking' || (auth.state === 'ready' && status === 'loading')) {
    return <EnejiLoader variant="page" label="Loading Club Dashboard…" />;
  }
  if (auth.state === 'error' || status === 'error' || !context) {
    return (
      <div class="cd-core cd-blocking">
        <div class="card cd-blocking__card">
          <BrandMark />
          <EmptyState tone="error" icon="fa-cloud-bolt" title="Your dashboard could not be loaded"
            hint={auth.message || 'Your club profile could not be retrieved from the EnejiStats server. Nothing is shown until live data is available.'}
            onRetry={() => (auth.state === 'error' ? setAuthAttempt((n) => n + 1) : window.location.reload())} />
          <button type="button" class="btn btn-outline btn-sm" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
        </div>
      </div>
    );
  }

  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];

  return (
    <DashboardContext.Provider value={context}>
      <div class="cd-core cd-chrome">
        <a class="skip-link" href="#cd-content">Skip to content</a>
        <ToastContainer toasts={toasts} removeToast={removeToast} />

        {wizard && !Wizard ? <div class="modal-overlay"><EnejiLoader variant="inline" label="Opening secure payment…" /></div> : null}
        {wizard && Wizard ? (
          <Wizard key={wizardResume?.reference || wizardResume?.plan || 'new'} type={wizard} role="CLUB" level={clubLevelRaw(club)} resume={wizardResume} onClose={() => { setWizard(null); setWizardResume(null); void reload(['tokens', 'transactions', 'notifications']); }}
            onError={(message, type) => addToast(message, type)}
            onCopy={() => addToast('Copied to clipboard', 'success', 2000)}
            onComplete={() => addToast('Payment receipt submitted. Admin will verify it shortly.', 'success', 7000)} />
        ) : null}

        <header class="dashboard-header">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="cd-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">Club Dashboard</span></div>
          <div class="header-right">
            <DeadlineCenter items={deadlines} toast={addToast} />
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Logout</button>
          </div>
        </header>

        <div class={`nav-overlay ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="cd-sidebar" class={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu">
          <div class="sidebar-header">
            <div class="sidebar-brand"><BrandMark /></div>
            <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
          </div>
          <div class="sidebar-club">
            <img class="sidebar-club-badge" src={badge} alt={`${name} badge`} decoding="async" onError={imageFallback(badgeFallback(name))} />
            <div class="sidebar-club-name">{name}</div>
            <div class="sidebar-club-cat">{level || '—'}</div>
            {club?.is_verified ? <span class="sidebar-verified"><i class="fas fa-check" aria-hidden="true"></i> Verified</span> : null}
          </div>
          <button type="button" class={`sidebar-token-widget ${tokenBalance <= 0 ? 'empty' : tokenBalance < 5 ? 'low' : ''}`} onClick={() => goTab('tokens')} aria-label={`${tokenBalance} tokens available. Open Tokens`}>
            <div class="sidebar-token-balance">{tokenBalance}</div>
            <div class="sidebar-token-label">{tokenBalance === 1 ? 'Token' : 'Tokens'}</div>
            {tokenLocked > 0 ? <div class="sidebar-token-locked"><i class="fas fa-lock" aria-hidden="true"></i> {tokenLocked} reserved</div> : null}
            <span class="sidebar-token-topup"><i class="fas fa-plus" aria-hidden="true"></i> Top Up</span>
          </button>
          <div class="sidebar-nav">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" class={`sidebar-nav-item ${activeTab === tab.id ? 'active' : ''}`} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i>
                <span>{tab.label}</span>
                {tab.id === 'notifications' && unreadCount > 0 ? <span class="notif-badge" aria-label={`${unreadCount} unread`}>{unreadCount}</span> : null}
              </button>
            ))}
            <button type="button" class="sidebar-nav-item" onClick={() => { void logout(); }}>
              <i class="fas fa-sign-out-alt" aria-hidden="true"></i><span>Logout</span>
            </button>
          </div>
          <div class="sidebar-footer">© {new Date().getFullYear()} EnejiStats</div>
        </nav>
      </div>

      <main class="cd-main">
        <div class="cd-core cd-chrome">
          <div class="tab-bar" role="tablist" aria-label="Dashboard sections">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" id={`cd-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls="cd-content" class={`tab-btn ${activeTab === tab.id ? 'active' : ''}`} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tab.label}
                {tab.id === 'notifications' && unreadCount > 0 ? <span class="tab-count" aria-label={`${unreadCount} unread`}>{unreadCount}</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div class="cd-page" id="cd-content" role="tabpanel" aria-labelledby={`cd-tab-${current.id}`} tabIndex={-1}>
          {/* Visited tabs stay mounted so forms and filters survive a tab switch. */}
          {TABS.filter((tab) => tab.id === activeTab || visited.includes(tab.id)).map((tab) => (
            <section key={tab.id} class={`cd-tab ${SCOPE_CLASS[tab.scope]}`} hidden={tab.id !== activeTab} data-tab={tab.id}>
              <LazyTab tab={tab} active={tab.id === activeTab} />
            </section>
          ))}
        </div>

        <div class="cd-core cd-chrome">
          <button type="button" class="support-fab" aria-label="Support" title="Support" onClick={() => goTab('account', 'support')}><i class="fas fa-headset" aria-hidden="true"></i></button>
        </div>
      </main>
    </DashboardContext.Provider>
  );
}
