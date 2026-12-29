/**
 * DcoApp — layout shell and internal router for the Data Collection Officer dashboard.
 *
 * Restores the session, loads live data, renders the header, sidebar and tab bar, and
 * lazy-loads each tab as its own chunk. Assignments, the stats tracker, registration,
 * finance and support are native tabs that read one store — there are no iframes.
 * Access is enforced by the FastAPI routes; the checks here only decide where to send
 * the visitor.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, redirectToLogin, trackerApi } from './api';
import BrandMark from './components/BrandMark';
import EmptyState from './components/EmptyState';
import EnejiLoader from './components/EnejiLoader';
import { ToastContainer, useToast } from './components/Toast';
import { initials, text, userName, userPhoto } from './lib/format';
import { DcoContext, SCOPE_LABELS, useDcoStore, type DcoContextValue, type TrackerSession } from './state/useDco';
import type { TabId } from './types';
import ThemeToggle from './components/ThemeToggle';
import DeadlineCenter from './components/DeadlineCenter';
import { useDcoDeadlines } from './lib/deadlines';

interface TabDef { id: TabId; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; }

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-house', load: () => import('./tabs/OverviewTab') },
  { id: 'assignments', label: 'Assignments', icon: 'fa-clipboard-list', load: () => import('./tabs/AssignmentsTab') },
  { id: 'tracker', label: 'Stats Tracker', icon: 'fa-stopwatch', load: () => import('./tabs/TrackerTab') },
  { id: 'registration', label: 'Registration', icon: 'fa-user-plus', load: () => import('./tabs/RegistrationTab') },
  { id: 'finance', label: 'Finance & Activity', icon: 'fa-wallet', load: () => import('./tabs/FinanceTab') },
  { id: 'notifications', label: 'Notifications', icon: 'fa-bell', load: () => import('./tabs/NotificationsTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', load: () => import('./tabs/AccountTab') },
  { id: 'support', label: 'Support', icon: 'fa-headset', load: () => import('./tabs/SupportTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
/** Old addresses (?tab=stats, ?tab=dashboard) keep working. */
const TAB_ALIASES: Record<string, TabId> = { dashboard: 'overview', stats: 'tracker', 'stats-tracker': 'tracker', tokens: 'finance' };
const INACTIVITY_MS = 15 * 60 * 1000;
const HEARTBEAT_MS = 30 * 1000;

const tabFromUrl = (): TabId => {
  const value = new URLSearchParams(window.location.search).get('tab') || window.location.hash.replace(/^#/, '');
  return TAB_ALIASES[value] ?? ((TAB_IDS as string[]).includes(value) ? (value as TabId) : 'overview');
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
    return <div class="card"><EmptyState tone="error" title={`${tab.label} could not be loaded`} hint="Check your connection and try again." onRetry={() => setAttempt((n) => n + 1)} /></div>;
  }
  if (!state.Component) return <EnejiLoader label={`Loading ${tab.label}…`} />;
  const Component = state.Component;
  return <Component active={active} />;
}

const SESSION_KEY = 'enejistats_dco_tracker_session';

export default function DcoApp() {
  const { toasts, addToast, removeToast } = useToast();
  const [auth, setAuth] = useState<{ state: 'checking' | 'ready' | 'error'; uid: string | null; message?: string }>({ state: 'checking', uid: null });
  const [authAttempt, setAuthAttempt] = useState(0);
  const [activeTab, setActiveTab] = useState<TabId>(tabFromUrl);
  const [visited, setVisited] = useState<TabId[]>(() => [tabFromUrl()]);
  const [requestedSubTab, setRequestedSubTab] = useState<string | null>(() => new URLSearchParams(window.location.search).get('view'));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // The open match survives a reload, so an accidental refresh mid-match returns straight to the tracker.
  const [session, setSessionState] = useState<TrackerSession | null>(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) || 'null');
      if (saved && (saved.mode === 'club' || saved.mode === 'player') && Array.isArray(saved.assignmentIds) && saved.assignmentIds.length) {
        return { mode: saved.mode, assignmentIds: saved.assignmentIds.map(String), nonce: 1 };
      }
    } catch { /* unreadable storage simply means no open match */ }
    return null;
  });
  const setSession = useCallback((next: TrackerSession | null | ((current: TrackerSession | null) => TrackerSession | null)) => {
    setSessionState((current) => {
      const value = typeof next === 'function' ? next(current) : next;
      try {
        if (value) window.sessionStorage.setItem(SESSION_KEY, JSON.stringify({ mode: value.mode, assignmentIds: value.assignmentIds }));
        else window.sessionStorage.removeItem(SESSION_KEY);
      } catch { /* storage may be unavailable; the match still runs */ }
      return value;
    });
  }, []);
  const trackerBusy = useRef(false);
  const failureShown = useRef(false);
  const knownNotifications = useRef<Set<string> | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  const store = useDcoStore(auth.uid);
  const { data, status, failed } = store;
  const user = data.user;

  /* ── Session ─────────────────────────────────────────────── */
  useEffect(() => {
    const controller = new AbortController();
    setAuth({ state: 'checking', uid: null });
    authApi.me(controller.signal)
      .then((me) => {
        const uid = me?.dco_id || me?.user_id || me?._id;
        if (!uid || String(me.role || '').toLowerCase() !== 'dco') { redirectToLogin(); return; }
        setAuth({ state: 'ready', uid: String(uid) });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) { redirectToLogin(); return; }
        setAuth({ state: 'error', uid: null, message: error instanceof ApiError ? error.message : 'The EnejiStats server could not be reached.' });
      });
    return () => controller.abort();
  }, [authAttempt]);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) authApi.me().catch((error) => { if (isAuthError(error)) redirectToLogin(); });
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const logout = useCallback(async () => {
    if (trackerBusy.current && !window.confirm('A match is being tracked. Signing out stops the tracker (your saved draft is kept). Sign out anyway?')) return;
    if (auth.uid) await trackerApi.stopHeartbeat(auth.uid).catch(() => undefined);
    try { await authApi.logout(); } catch { /* the session is cleared locally either way */ }
    redirectToLogin();
  }, [auth.uid]);

  // Sign out after 15 minutes without interaction — never in the middle of a tracked match.
  useEffect(() => {
    if (auth.state !== 'ready') return undefined;
    let timer = 0;
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { if (trackerBusy.current) reset(); else void logout(); }, INACTIVITY_MS);
    };
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((name) => window.addEventListener(name, reset, { passive: true }));
    reset();
    return () => { window.clearTimeout(timer); events.forEach((name) => window.removeEventListener(name, reset)); };
  }, [auth.state, logout]);

  // Closing or reloading the page during a match asks first.
  useEffect(() => {
    const onUnload = (event: BeforeUnloadEvent) => { if (trackerBusy.current) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Tells the supervisor this dashboard is open, and on which screen and match.
  const openAssignment = session?.assignmentIds[0] ?? '';
  useEffect(() => {
    if (auth.state !== 'ready' || !auth.uid) return undefined;
    const officer = auth.uid;
    const beat = () => { trackerApi.heartbeat(officer, { screen: activeTab, assignment_id: openAssignment }).catch(() => undefined); };
    beat();
    const timer = window.setInterval(beat, HEARTBEAT_MS);
    const onVisible = () => { if (!document.hidden) beat(); };
    document.addEventListener('visibilitychange', onVisible);
    const onLeave = () => { void fetch(`/api/dco/${encodeURIComponent(officer)}/liveness/heartbeat`, { method: 'DELETE', credentials: 'include', keepalive: true }).catch(() => undefined); };
    window.addEventListener('pagehide', onLeave);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('pagehide', onLeave); };
  }, [auth.state, auth.uid, activeTab, openAssignment]);

  /* ── Navigation ──────────────────────────────────────────── */
  const goTab = useCallback((tab: TabId, subTab?: string) => {
    setActiveTab(tab);
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    setRequestedSubTab(subTab ?? null);
    setSidebarOpen(false);
    const url = new URL(window.location.href);
    if (tab === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    ['view', 'match_id', 'assignment_id'].forEach((key) => url.searchParams.delete(key));
    url.hash = '';
    window.history.replaceState(null, '', url);
    window.scrollTo({ top: 0 });
  }, []);

  const openTracker = useCallback((mode: 'club' | 'player', assignmentIds: string[]) => {
    setSession((current) => ({ mode, assignmentIds, nonce: (current?.nonce ?? 0) + 1 }));
    goTab('tracker');
  }, [goTab, setSession]);
  const closeTracker = useCallback(() => { trackerBusy.current = false; setSession(null); }, [setSession]);
  const setTrackerBusy = useCallback((busy: boolean) => { trackerBusy.current = busy; }, []);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setSidebarOpen(false); menuButton.current?.focus(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen]);

  /* ── Derived display values ──────────────────────────────── */
  const name = userName(user);
  const photo = userPhoto(user);
  const unreadCount = data.notifications.filter((n) => !n.read).length;
  const awaitingCount = data.assignments.filter((a) => a.status === 'assigned').length;
  const tokenBalance = Number(data.metrics.token_balance ?? 0) || 0;
  const badges: Partial<Record<TabId, number>> = { notifications: unreadCount, assignments: awaitingCount };

  useEffect(() => {
    const label = TABS.find((tab) => tab.id === activeTab)?.label || 'Dashboard';
    document.title = user ? `${name} — ${label} | EnejiStats` : 'DCO Dashboard | EnejiStats';
  }, [activeTab, name, user]);

  useEffect(() => {
    if (status !== 'ready' || !failed.length || failureShown.current) return;
    failureShown.current = true;
    addToast(`Some sections could not be loaded: ${failed.map((scope) => SCOPE_LABELS[scope]).join(', ')}.`, 'warning', 7000);
  }, [status, failed, addToast]);

  // A notification that arrives while the dashboard is open is announced once, wherever the officer is.
  useEffect(() => {
    if (status !== 'ready') return;
    const ids = data.notifications.map((n) => String(n._id || n.id || ''));
    if (!knownNotifications.current) { knownNotifications.current = new Set(ids); return; }
    const fresh = data.notifications.filter((n) => !n.read && !knownNotifications.current!.has(String(n._id || n.id || '')));
    ids.forEach((id) => knownNotifications.current!.add(id));
    if (!fresh.length) return;
    const label = text(fresh[0].title || fresh[0].message) || 'New notification';
    addToast(fresh.length > 1 ? `${fresh.length} new notifications. Latest: ${label}` : label, 'info', 7000);
  }, [status, data.notifications, addToast]);

  const deadlines = useDcoDeadlines(data.assignments, goTab, session?.assignmentIds);

  const context = useMemo<DcoContextValue | null>(() => (auth.uid ? {
    ...store, uid: auth.uid, toast: addToast, goTab, requestedSubTab, session, openTracker, closeTracker, setTrackerBusy, logout: () => { void logout(); },
  } : null), [store, auth.uid, addToast, goTab, requestedSubTab, session, openTracker, closeTracker, setTrackerBusy, logout]);

  /* ── Blocking states ─────────────────────────────────────── */
  if (auth.state === 'checking' || (auth.state === 'ready' && status === 'loading')) {
    return <EnejiLoader variant="page" label="Loading DCO Dashboard…" />;
  }
  if (auth.state === 'error' || status === 'error' || !context) {
    return (
      <div class="dc-core dc-blocking">
        <div class="card dc-blocking__card">
          <BrandMark />
          <EmptyState tone="error" icon="fa-cloud-bolt" title="Your dashboard could not be loaded"
            hint={auth.message || 'Your officer profile could not be retrieved from the EnejiStats server. Nothing is shown until live data is available.'}
            onRetry={() => (auth.state === 'error' ? setAuthAttempt((n) => n + 1) : window.location.reload())} />
          <button type="button" class="btn btn-outline btn-sm" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
        </div>
      </div>
    );
  }

  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const available = user?.is_available !== false;

  return (
    <DcoContext.Provider value={context}>
      <div class="dc-core dc-chrome">
        <a class="skip-link" href="#dc-content">Skip to content</a>
        <ToastContainer toasts={toasts} removeToast={removeToast} />

        <header class="dashboard-header">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="dc-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">DCO Dashboard</span></div>
          <div class="header-right">
            {session ? <button type="button" class="dc-live-chip" onClick={() => goTab('tracker')}><span class="dc-live-dot" aria-hidden="true"></span> Tracker open</button> : null}
            <DeadlineCenter items={deadlines} toast={addToast} />
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Logout</button>
          </div>
        </header>

        <div class={`nav-overlay ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="dc-sidebar" class={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu">
          <div class="sidebar-header">
            <div class="sidebar-brand"><BrandMark /></div>
            <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
          </div>
          <div class="sidebar-club">
            {photo
              ? <img class="sidebar-club-badge dc-avatar" src={photo} alt={`${name} photo`} decoding="async" />
              : <div class="sidebar-club-badge dc-avatar dc-avatar--initials" aria-hidden="true">{initials(name)}</div>}
            <div class="sidebar-club-name">{name}</div>
            <div class="sidebar-club-cat">{text(user?.dco_id) || 'Data Collection Officer'}{user?.tier ? ` · Tier ${user.tier}` : ''}</div>
            <span class={`sidebar-verified ${available ? '' : 'dc-off'}`}><i class={`fas ${available ? 'fa-circle-check' : 'fa-circle-pause'}`} aria-hidden="true"></i> {available ? 'Available' : 'Unavailable'}</span>
          </div>
          <button type="button" class={`sidebar-token-widget ${tokenBalance <= 0 ? 'empty' : tokenBalance < 3 ? 'low' : ''}`} onClick={() => goTab('finance', 'tokens')} aria-label={`${tokenBalance} tokens available. Open Finance`}>
            <div class="sidebar-token-balance">{tokenBalance}</div>
            <div class="sidebar-token-label">{tokenBalance === 1 ? 'Token' : 'Tokens'}</div>
            <span class="sidebar-token-topup"><i class="fas fa-plus" aria-hidden="true"></i> Top Up</span>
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

      <main class="dc-main">
        <div class="dc-core dc-chrome">
          <div class="tab-bar" role="tablist" aria-label="Dashboard sections">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" id={`dc-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls="dc-content" class={`tab-btn ${activeTab === tab.id ? 'active' : ''}`} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tab.label}
                {badges[tab.id] ? <span class="tab-count" aria-label={`${badges[tab.id]} waiting`}>{badges[tab.id]}</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div class="dc-page" id="dc-content" role="tabpanel" aria-labelledby={`dc-tab-${current.id}`} tabIndex={-1}>
          {/* Visited tabs stay mounted, so a running match keeps its clock while the officer checks another tab. */}
          {TABS.filter((tab) => tab.id === activeTab || visited.includes(tab.id)).map((tab) => (
            <section key={tab.id} class="dc-tab dc-core" hidden={tab.id !== activeTab} data-tab={tab.id}>
              <LazyTab tab={tab} active={tab.id === activeTab} />
            </section>
          ))}
        </div>
      </main>
    </DcoContext.Provider>
  );
}
