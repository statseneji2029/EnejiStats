/**
 * PlayerApp — layout shell and internal router for the player dashboard.
 *
 * Responsibilities: restore the session, load live data, render the header,
 * collapsible sidebar and tab bar, and lazy-load each tab as its own chunk.
 * Access is enforced by the FastAPI routes; the checks here only decide
 * where to send the visitor.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, playerApi, redirectToLogin } from './api';
import BrandMark from './components/BrandMark';
import EmptyState from './components/EmptyState';
import EnejiLoader from './components/EnejiLoader';
import ModalDrawer from './components/ModalDrawer';
import type { PaymentResume, PaymentWizardProps } from './components/PaymentWizard';
import StatsDues from './components/StatsDues';
import { ToastContainer, useToast } from './components/Toast';
import { fmtDate, imageFallback, initialsAvatar, playerCategory, playerCategoryKey, playerFullName, playerPhoto, playerPositionDisplay, playerShortName } from './lib/format';
import { DashboardContext, SCOPE_LABELS, usePlayerDashboard, type DashboardContextValue } from './state/usePlayerDashboard';
import type { PaymentKind, PlayerNotification, TabId } from './types';
import ThemeToggle from './components/ThemeToggle';
import DeadlineCenter from './components/DeadlineCenter';
import { usePlayerDeadlines } from './lib/deadlines';

interface TabDef { id: TabId; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; scope: 'core' | 'stats' | 'mc'; }

const TABS: TabDef[] = [
  { id: 'profile', label: 'My Profile', icon: 'fa-user', scope: 'core', load: () => import('./tabs/ProfileTab') },
  { id: 'stats', label: 'My Stats', icon: 'fa-chart-bar', scope: 'stats', load: () => import('./tabs/StatsTab') },
  { id: 'matchcentre', label: 'Match Centre', icon: 'fa-futbol', scope: 'mc', load: () => import('./tabs/MatchCentreTab') },
  { id: 'career', label: 'Career', icon: 'fa-briefcase', scope: 'core', load: () => import('./tabs/CareerTab') },
  { id: 'subscription', label: 'Tokens', icon: 'fa-coins', scope: 'core', load: () => import('./tabs/TokensTab') },
  { id: 'notifications', label: 'Notifications', icon: 'fa-bell', scope: 'core', load: () => import('./tabs/NotificationsTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', scope: 'core', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const SCOPE_CLASS = { core: 'pd-core', stats: 'pd-stats', mc: 'pd-mc' } as const;
const INACTIVITY_MS = 10 * 60 * 1000;

const tabFromUrl = (): TabId => {
  const value = new URLSearchParams(window.location.search).get('tab') || window.location.hash.replace(/^#/, '');
  return (TAB_IDS as string[]).includes(value) ? (value as TabId) : 'profile';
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
    return <div class="pd-core"><div class="card"><EmptyState tone="error" title={`${tab.label} could not be loaded`} hint="Check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} /></div></div>;
  }
  if (!state.Component) return <EnejiLoader label={`Loading ${tab.label}…`} />;
  const Component = state.Component;
  return <Component active={active} />;
}

export default function PlayerApp() {
  const { toasts, addToast, removeToast } = useToast();
  const [auth, setAuth] = useState<{ state: 'checking' | 'ready' | 'error'; uid: string | null; message?: string }>({ state: 'checking', uid: null });
  const [authAttempt, setAuthAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState<TabId>(tabFromUrl);
  const [visited, setVisited] = useState<TabId[]>(() => [tabFromUrl()]);
  const [requestedSubTab, setRequestedSubTab] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [wizard, setWizard] = useState<PaymentKind | null>(null);
  /** Set when the wizard continues a payment that was started earlier (Payments in progress). */
  const [wizardResume, setWizardResume] = useState<PaymentResume | null>(null);
  const [opportunities, setOpportunities] = useState<PlayerNotification[] | null>(null);
  const opportunitiesShown = useRef(false);
  const failureShown = useRef(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  const store = usePlayerDashboard(auth.uid);
  const { data, status, failed, reload, patch } = store;
  const player = data.player;

  /* ── Session ─────────────────────────────────────────────── */
  useEffect(() => {
    const controller = new AbortController();
    setAuth({ state: 'checking', uid: null });
    authApi.me(controller.signal)
      .then((me) => {
        const uid = me?.player_id || me?.user_id || me?._id;
        if (!uid || String(me.role || '').toLowerCase() !== 'player') { redirectToLogin(); return; }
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

  // Sign out after 10 minutes without interaction.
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
  const goTab = useCallback((tab: TabId, subTab?: string) => {
    setActiveTab(tab);
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    setRequestedSubTab(subTab ?? null);
    setSidebarOpen(false);
    const url = new URL(window.location.href);
    if (tab === 'profile') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    url.hash = '';
    window.history.replaceState(null, '', url);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setSidebarOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  /* ── Derived display values ──────────────────────────────── */
  const fullName = playerFullName(player);
  const shortName = playerShortName(player);
  const photoUrl = playerPhoto(player);
  const positionDisplay = playerPositionDisplay(player);
  const category = playerCategory(player);
  const catKey = playerCategoryKey(player);
  const tokenBalance = data.tokens.balance ?? 0;
  const tokenLocked = data.tokens.locked ?? 0;
  const availableTokens = tokenBalance - tokenLocked;
  const unreadCount = data.notifications.filter((n) => !n.read).length;
  const tabLabel = (tab: TabDef) => (tab.id === 'stats' ? `${shortName || 'Player'} Stats` : tab.label);

  useEffect(() => {
    document.body.className = [document.body.classList.contains('modal-open') ? 'modal-open' : '', player ? `cat-${catKey}` : ''].filter(Boolean).join(' ');
  }, [catKey, player]);

  useEffect(() => {
    document.title = activeTab === 'stats' ? `${shortName || 'Player'} Stats | EnejiStats` : `${shortName || 'Player'} Dashboard | EnejiStats`;
  }, [activeTab, shortName]);

  // Tell the player exactly which sections could not be loaded.
  useEffect(() => {
    if (status !== 'ready' || !failed.length || failureShown.current) return;
    failureShown.current = true;
    addToast(`Some sections could not be loaded: ${failed.map((scope) => SCOPE_LABELS[scope]).join(', ')}.`, 'warning', 7000);
  }, [status, failed, addToast]);

  // New competitions and trials are announced once per visit, from unread notifications only.
  useEffect(() => {
    if (status !== 'ready' || opportunitiesShown.current) return;
    opportunitiesShown.current = true;
    const items = data.notifications.filter((n) => !n.read && (n.type === 'competition' || n.type === 'trial'));
    if (items.length) setOpportunities(items);
  }, [status, data.notifications]);

  // Once seen, an announcement is marked read so it is not shown again on the next visit.
  const closeOpportunities = useCallback((thenGo?: () => void) => {
    const ids = (opportunities ?? []).map((item) => String(item._id || item.id || '')).filter(Boolean);
    setOpportunities(null);
    if (auth.uid && ids.length) {
      const uid = auth.uid;
      patch((current) => ({ notifications: current.notifications.map((n) => (ids.includes(String(n._id || n.id)) ? { ...n, read: true } : n)) }));
      ids.forEach((id) => { playerApi.markNotificationRead(uid, id).catch(() => { /* it stays unread and is announced again */ }); });
    }
    thenGo?.();
  }, [opportunities, auth.uid, patch]);

  const openWizard = useCallback((kind: PaymentKind, resume?: PaymentResume) => { setSidebarOpen(false); setWizardResume(resume ?? null); setWizard(kind); }, []);

  // The payment wizard is only downloaded when the player opens it.
  const [Wizard, setWizardComponent] = useState<ComponentType<PaymentWizardProps> | null>(null);
  useEffect(() => {
    if (!wizard || Wizard) return;
    let live = true;
    import('./components/PaymentWizard')
      .then((module) => { if (live) setWizardComponent(() => module.default); })
      .catch(() => { if (live) { setWizard(null); addToast('The payment window could not be opened. Check your connection and try again.', 'error'); } });
    return () => { live = false; };
  }, [wizard, Wizard, addToast]);

  const deadlines = usePlayerDeadlines(data, goTab);

  const context = useMemo<DashboardContextValue | null>(() => (auth.uid ? {
    ...store, uid: auth.uid, toast: addToast, goTab, requestedSubTab, openWizard, logout: () => { void logout(); },
  } : null), [store, auth.uid, addToast, goTab, requestedSubTab, openWizard, logout]);

  /* ── Blocking states ─────────────────────────────────────── */
  if (auth.state === 'checking' || (auth.state === 'ready' && status === 'loading')) {
    return <EnejiLoader variant="page" label="Loading your dashboard…" />;
  }
  if (auth.state === 'error' || status === 'error' || !context) {
    return (
      <div class="pd-core pd-blocking">
        <div class="card pd-blocking__card">
          <BrandMark />
          <EmptyState tone="error" icon="fa-cloud-bolt" title="Your dashboard could not be loaded"
            hint={auth.message || 'Your profile could not be retrieved from the EnejiStats server. Nothing is shown until live data is available.'}
            onRetry={() => (auth.state === 'error' ? setAuthAttempt((n) => n + 1) : window.location.reload())} />
          <button type="button" class="btn btn-outline btn-sm" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
        </div>
      </div>
    );
  }

  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];

  return (
    <DashboardContext.Provider value={context}>
      <div class="pd-core pd-chrome">
        <a class="skip-link" href="#pd-content">Skip to content</a>
        <ToastContainer toasts={toasts} removeToast={removeToast} />

        {wizard && !Wizard ? <div class="modal-overlay"><EnejiLoader variant="inline" label="Opening secure payment…" /></div> : null}
        {wizard && Wizard ? (
          <Wizard key={wizardResume?.reference || wizardResume?.plan || 'new'} type={wizard} role="PLAYER" resume={wizardResume} onClose={() => { setWizard(null); setWizardResume(null); void reload(['tokens', 'transactions', 'notifications']); }}
            onError={(message, type) => addToast(message, type)}
            onCopy={() => addToast('Copied to clipboard', 'success', 2000)}
            onComplete={() => addToast('Payment submitted! Our team will review within 24–48 hours.', 'success', 7000)} />
        ) : null}

        {opportunities ? (
          <ModalDrawer title={<><i class="fas fa-trophy" aria-hidden="true"></i> New Competitions &amp; Trials Available</>} onClose={() => closeOpportunities()} width={520} labelId="pd-opportunities-title">
            <p class="pd-muted" style="margin-bottom:1rem;">The following opportunities are now open:</p>
            {opportunities.map((item) => (
              <div key={item._id || item.id} class="competition-card">
                <div class="competition-card-title">{item.title || item.name || 'New opportunity'}</div>
                <p style="font-size:0.82rem;color:#374151;margin-bottom:0.4rem;">{item.message || item.description}</p>
                <div class="competition-card-meta">
                  {item.organizer ? <span><i class="fas fa-building" aria-hidden="true"></i> {item.organizer}</span> : null}
                  {item.date ? <span><i class="fas fa-calendar" aria-hidden="true"></i> {fmtDate(item.date)}</span> : null}
                </div>
              </div>
            ))}
            <button type="button" class="btn btn-primary" style="width:100%;margin-top:1rem;" onClick={() => closeOpportunities(() => goTab('career', 'competitions'))}>View All Competitions <i class="fas fa-arrow-right" aria-hidden="true"></i></button>
            <button type="button" class="btn btn-outline" style="width:100%;margin-top:0.5rem;" onClick={() => closeOpportunities()}>Dismiss</button>
          </ModalDrawer>
        ) : null}

        <header class="dashboard-header">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="pd-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">Player Dashboard</span></div>
          <div class="header-right">
            <DeadlineCenter items={deadlines} toast={addToast} />
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Logout</button>
          </div>
        </header>

        <div class={`nav-overlay ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="pd-sidebar" class={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu" aria-hidden={!sidebarOpen} {...(sidebarOpen ? {} : { inert: true })}>
          <div class="sidebar-header">
            <div>
              <div class="sidebar-brand"><BrandMark /></div>
              <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
            </div>
          </div>
          <div class="sidebar-player">
            <img class="sidebar-avatar" src={photoUrl} alt={shortName || 'Player photo'} onError={imageFallback(initialsAvatar(shortName, 96))} />
            <div class="sidebar-player-name">{fullName}</div>
            <div class="sidebar-player-pos">{positionDisplay} | {category || '—'}</div>
            {player?.is_verified ? <span class="sidebar-verified"><i class="fas fa-check" aria-hidden="true"></i> Verified</span> : null}
          </div>
          <button type="button" class={`sidebar-token-widget ${availableTokens <= 0 ? 'empty' : availableTokens < 3 ? 'low' : ''}`} onClick={() => openWizard('TOKEN_PURCHASE')} aria-label={`${tokenBalance} tokens. Top up`}>
            <div class="sidebar-token-balance">{tokenBalance}</div>
            <div class="sidebar-token-label">{tokenBalance === 1 ? 'Token' : 'Tokens'}</div>
            {tokenLocked > 0 ? <div class="sidebar-token-locked"><i class="fas fa-lock" aria-hidden="true"></i> {tokenLocked} locked</div> : null}
            <span class="sidebar-token-topup"><i class="fas fa-plus" aria-hidden="true"></i> Top Up</span>
          </button>
          <div class="sidebar-nav">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" class={`sidebar-nav-item ${activeTab === tab.id ? 'active' : ''}`} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i>
                <span>{tabLabel(tab)}</span>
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

      <main class="pd-main">
        <div class="pd-core pd-chrome">
          <div class="tab-bar" role="tablist" aria-label="Dashboard sections">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" id={`pd-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls="pd-content" class={`tab-btn ${activeTab === tab.id ? 'active' : ''}`} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tabLabel(tab)}
                {tab.id === 'notifications' && unreadCount > 0 ? <span class="tab-badge" aria-label={`${unreadCount} unread`}>{unreadCount}</span> : null}
              </button>
            ))}
          </div>
        </div>

        <StatsDues />

        <div class="pd-page" id="pd-content" role="tabpanel" aria-labelledby={`pd-tab-${current.id}`} tabIndex={-1}>
          {/* Visited tabs stay mounted so forms and filters survive a tab switch. */}
          {TABS.filter((tab) => tab.id === activeTab || visited.includes(tab.id)).map((tab) => (
            <section key={tab.id} class={`pd-tab ${SCOPE_CLASS[tab.scope]}`} hidden={tab.id !== activeTab} data-tab={tab.id}>
              <LazyTab tab={tab} active={tab.id === activeTab} />
            </section>
          ))}
        </div>
      </main>
    </DashboardContext.Provider>
  );
}
