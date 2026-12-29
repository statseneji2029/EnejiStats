/**
 * ContentManagerApp — layout shell and internal router for the content manager dashboard.
 *
 * Responsibilities: restore the session, load live data, render the header,
 * collapsible sidebar and tab bar, lazy-load each tab as its own chunk and
 * host the dialogs any tab can open (player report, agreement, linked matches).
 * Access is enforced by the FastAPI routes; the checks here only decide
 * where to send the visitor.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, redirectToLogin } from './api';
import Avatar from './components/Avatar';
import BrandMark from './components/BrandMark';
import EmptyState from './components/EmptyState';
import EnejiLoader from './components/EnejiLoader';
import { ToastContainer, useToast } from './components/Toast';
import { isOpenRequest, plural } from './lib/format';
import { DashboardContext, SCOPE_LABELS, useContentManager, type DashboardContextValue } from './state/useContentManager';
import { useLiveChannel } from './lib/live';
import { useDismissals, useNow } from './tabs/matchcentre/hooks';
import { groupLinkedMatches, linkedMatchAvailable } from './tabs/matchcentre/logic';
import AgreementModal from './tabs/shared/AgreementModal';
import LinkedMatchesModal from './tabs/shared/LinkedMatchesModal';
import PlayerReportModal from './tabs/shared/PlayerReportModal';
import type { Dict, MatchCentreView, RequestIntent, TabId } from './types';
import ThemeToggle from './components/ThemeToggle';
import DeadlineCenter from './components/DeadlineCenter';
import { useContentManagerDeadlines } from './lib/deadlines';

interface TabDef { id: TabId; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; }

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-gauge-high', load: () => import('./tabs/OverviewTab') },
  { id: 'portfolio', label: 'My Players', icon: 'fa-users', load: () => import('./tabs/PortfolioTab') },
  { id: 'discover', label: 'Find Players', icon: 'fa-compass', load: () => import('./tabs/DiscoverTab') },
  { id: 'matchcentre', label: 'Match Centre', icon: 'fa-futbol', load: () => import('./tabs/MatchCentreTab') },
  { id: 'agreements', label: 'Agreements', icon: 'fa-file-signature', load: () => import('./tabs/AgreementsTab') },
  { id: 'social', label: 'Social Studio', icon: 'fa-share-nodes', load: () => import('./tabs/SocialTab') },
  { id: 'notifications', label: 'Notifications', icon: 'fa-bell', load: () => import('./tabs/NotificationsTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const MANAGER_ROLES = ['content_manager', 'contentmanager', 'admin'];
const INACTIVITY_MS = 10 * 60 * 1000;
/** Older links used the previous tab names. */
const LEGACY_TABS: Record<string, TabId> = { request: 'matchcentre', requests: 'matchcentre', relationships: 'agreements' };

const tabFromUrl = (): TabId => {
  const value = new URLSearchParams(window.location.search).get('tab') || window.location.hash.replace(/^#/, '');
  if ((TAB_IDS as string[]).includes(value)) return value as TabId;
  return LEGACY_TABS[value] ?? 'overview';
};
const normRole = (value: unknown) => String(value || '').toLowerCase().replace(/[- ]/g, '_');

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
    return <div class="card"><EmptyState tone="error" title={`${tab.label} could not be loaded`} hint="Check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} /></div>;
  }
  if (!state.Component) return <EnejiLoader label={`Loading ${tab.label}…`} />;
  const Component = state.Component;
  return <Component active={active} />;
}

export default function ContentManagerApp() {
  const { toasts, addToast, removeToast } = useToast();
  const [auth, setAuth] = useState<{ state: 'checking' | 'ready' | 'error'; uid: string | null; message?: string }>({ state: 'checking', uid: null });
  const [authAttempt, setAuthAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState<TabId>(tabFromUrl);
  const [visited, setVisited] = useState<TabId[]>(() => [tabFromUrl()]);
  const [requestedView, setRequestedView] = useState<{ view: MatchCentreView; nonce: number } | null>(null);
  const [intent, setIntent] = useState<RequestIntent | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [reportPlayer, setReportPlayer] = useState<Dict | null>(null);
  const [agreementPlayer, setAgreementPlayer] = useState<Dict | null>(null);
  const [linkedOpen, setLinkedOpen] = useState(false);
  const [socialTarget, setSocialTarget] = useState<{ playerId: string; nonce: number } | null>(null);
  const failureShown = useRef(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  const store = useContentManager(auth.state === 'ready');
  // Live updates: one socket for the dashboard (the sign-in cookie identifies the manager).
  useLiveChannel(auth.state === 'ready' ? auth.uid : null);
  const { data, status, failed, reload } = store;
  const manager = data.manager;
  const now = useNow(30000);

  /* ── Session ─────────────────────────────────────────────── */
  useEffect(() => {
    const controller = new AbortController();
    setAuth({ state: 'checking', uid: null });
    authApi.me(controller.signal)
      .then((me) => {
        const allowed = MANAGER_ROLES.includes(normRole(me?.role)) || normRole(me?.sub_role) === 'content_manager';
        const uid = me?.user_id || me?.unique_id || me?._id;
        if (!uid || !allowed) { redirectToLogin(); return; }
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
  const goTab = useCallback((tab: TabId, view?: MatchCentreView) => {
    setActiveTab(tab);
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    if (view) setRequestedView({ view, nonce: Date.now() + Math.random() });
    setSidebarOpen(false);
    const url = new URL(window.location.href);
    if (tab === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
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

  /** Any tab can hand players (and a fixture) to the player stats request form. */
  const requestStats = useCallback((playerIds: string[], match?: Dict | null, message?: string) => {
    setIntent({ nonce: Date.now() + Math.random(), playerIds, match: match ?? null, message });
    setLinkedOpen(false);
    goTab('matchcentre', 'player');
  }, [goTab]);

  /* ── Matches the clubs have linked to managed players ────── */
  const linkedGroups = useMemo(() => groupLinkedMatches(data.linkedMatches, data.requests, now), [data.linkedMatches, data.requests, now]);
  const availableGroups = useMemo(() => linkedGroups.filter(linkedMatchAvailable), [linkedGroups]);
  const [dismissed, dismiss] = useDismissals(auth.uid);
  /* "Maybe later" given before the request window opens must not hide the notice once requests can be submitted. */
  const dismissKey = (group: Dict) => `${group.key}${group.window.state === 'early' ? ':early' : ''}`;
  const announced = status === 'ready' && !reportPlayer && !agreementPlayer ? availableGroups.filter((group: Dict) => !dismissed[dismissKey(group)]) : [];
  const showLinked = linkedOpen || announced.length > 0;
  const closeLinked = () => {
    announced.forEach((group: Dict) => dismiss(dismissKey(group), group.ko));
    setLinkedOpen(false);
  };

  /* ── Derived display values ──────────────────────────────── */
  const unreadCount = data.notifications.filter((n) => !n.read).length;
  const openRequests = data.requests.filter(isOpenRequest).length;
  const badges: Partial<Record<TabId, number>> = { notifications: unreadCount, matchcentre: availableGroups.length };

  useEffect(() => { document.title = `${TABS.find((tab) => tab.id === activeTab)?.label ?? 'Dashboard'} | Content Manager | EnejiStats`; }, [activeTab]);

  // Say exactly which sections could not be loaded.
  useEffect(() => {
    if (status !== 'ready' || !failed.length || failureShown.current) return;
    failureShown.current = true;
    addToast(`Some sections could not be loaded: ${failed.map((scope) => SCOPE_LABELS[scope]).join(', ')}.`, 'warning', 7000);
  }, [status, failed, addToast]);

  const deadlines = useContentManagerDeadlines(data, goTab);

  const context = useMemo<DashboardContextValue | null>(() => (auth.uid ? {
    ...store, toast: addToast, goTab, requestedView, intent, requestStats,
    openReport: setReportPlayer, openAgreement: setAgreementPlayer,
    openLinkedMatches: () => setLinkedOpen(true), logout: () => { void logout(); },
    socialTarget, openSocial: (playerId: string) => { setSocialTarget({ playerId, nonce: Date.now() + Math.random() }); goTab('social'); },
  } : null), [store, auth.uid, addToast, goTab, requestedView, intent, requestStats, logout, socialTarget]);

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
            hint={auth.message || 'Your account could not be retrieved from the EnejiStats server. Nothing is shown until live data is available.'}
            onRetry={() => (auth.state === 'error' ? setAuthAttempt((n) => n + 1) : window.location.reload())} />
          <button type="button" class="btn btn-outline btn-sm" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
        </div>
      </div>
    );
  }

  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const managerName = manager?.name || 'Content Manager';

  return (
    <DashboardContext.Provider value={context}>
      <div class="pd-core pd-mc pd-chrome">
        <a class="skip-link" href="#cm-content">Skip to content</a>
        <ToastContainer toasts={toasts} removeToast={removeToast} />

        {reportPlayer ? <PlayerReportModal player={reportPlayer} onClose={() => setReportPlayer(null)} /> : null}
        {agreementPlayer ? <AgreementModal player={agreementPlayer} onClose={() => setAgreementPlayer(null)} /> : null}
        {showLinked && !reportPlayer && !agreementPlayer ? (
          <LinkedMatchesModal groups={linkedOpen ? linkedGroups : announced} now={now} announcement={!linkedOpen}
            failed={failed.includes('linkedMatches')} onRetry={() => { void reload(['linkedMatches']); }}
            onClose={closeLinked}
            onRequest={(group: Dict) => {
              dismiss(dismissKey(group), group.ko);
              requestStats(group.open.map((p: Dict) => p.player_id), { ...group.fx, players: group.open },
                'Match details loaded into the request form. Review and submit when ready.');
            }} />
        ) : null}

        <header class="dashboard-header">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="cm-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">Content Manager</span></div>
          <div class="header-right">
            <button type="button" class="cm-header-refresh" aria-label="Refresh live data" title="Refresh live data" disabled={store.refreshing} onClick={() => { void reload().then(() => addToast('Dashboard refreshed.', 'success', 2000)); }}>
              <i class={`fas fa-rotate${store.refreshing ? ' fa-spin' : ''}`} aria-hidden="true"></i>
            </button>
            <DeadlineCenter items={deadlines} toast={addToast} />
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Logout</button>
          </div>
        </header>

        <div class={`nav-overlay ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="cm-sidebar" class={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu" aria-hidden={!sidebarOpen} {...(sidebarOpen ? {} : { inert: true })}>
          <div class="sidebar-header">
            <div>
              <div class="sidebar-brand"><BrandMark /></div>
              <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
            </div>
          </div>
          <div class="sidebar-player">
            <Avatar name={managerName} src={manager?.avatar} size={72} className="cm-sidebar-avatar" />
            <div class="sidebar-player-name">{managerName}</div>
            <div class="sidebar-player-pos">Content Manager{manager?.email ? ` | ${manager.email}` : ''}</div>
          </div>
          <button type="button" class="sidebar-token-widget cm-sidebar-widget" onClick={() => goTab('portfolio')} aria-label={`${plural(data.players.length, 'managed player')}. Open My Players`}>
            <div class="sidebar-token-balance">{data.players.length}</div>
            <div class="sidebar-token-label">{data.players.length === 1 ? 'Managed player' : 'Managed players'}</div>
            <div class="sidebar-token-locked"><i class="fas fa-satellite-dish" aria-hidden="true"></i> {plural(openRequests, 'open request')}</div>
          </button>
          <div class="sidebar-nav">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" class={`sidebar-nav-item ${activeTab === tab.id ? 'active' : ''}`} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i>
                <span>{tab.label}</span>
                {badges[tab.id] ? <span class="notif-badge" aria-label={`${badges[tab.id]} waiting`}>{badges[tab.id]}</span> : null}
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
              <button key={tab.id} type="button" role="tab" id={`cm-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls="cm-content" class={`tab-btn ${activeTab === tab.id ? 'active' : ''}`} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tab.label}
                {badges[tab.id] ? <span class="tab-badge" aria-label={`${badges[tab.id]} waiting`}>{badges[tab.id]}</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div class="pd-page" id="cm-content" role="tabpanel" aria-labelledby={`cm-tab-${current.id}`} tabIndex={-1}>
          {/* Visited tabs stay mounted so forms and filters survive a tab switch. */}
          {TABS.filter((tab) => tab.id === activeTab || visited.includes(tab.id)).map((tab) => (
            <section key={tab.id} class="pd-tab pd-core pd-mc cm-tab" hidden={tab.id !== activeTab} data-tab={tab.id}>
              <LazyTab tab={tab} active={tab.id === activeTab} />
            </section>
          ))}
        </div>
      </main>
    </DashboardContext.Provider>
  );
}
