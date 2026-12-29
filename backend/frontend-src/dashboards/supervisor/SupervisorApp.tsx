/**
 * SupervisorApp — layout shell and internal router for the supervisor dashboard.
 *
 * Restores the session, opens the live connection, renders header, sidebar and tab
 * bar, and lazy-loads each tab as its own chunk. Every tab is native; there are no
 * iframes. Access is enforced by the FastAPI routes.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, redirectToLogin, apiCall } from './api';
import BrandMark from './components/BrandMark';
import EmptyState from './components/EmptyState';
import EnejiLoader from './components/EnejiLoader';
import { ToastContainer, useToast } from './components/Toast';
import { first, initials, timeAgo } from './lib/format';
import { SupervisorContext, useLiveConnection, useNotices, useNow, type SupervisorContextValue } from './state/useSupervisor';
import type { Dict, TabId } from './types';
import ThemeToggle from './components/ThemeToggle';
import DeadlineCenter from './components/DeadlineCenter';
import { useSupervisorDeadlines } from './lib/deadlines';

interface TabDef { id: TabId; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; }

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-house', load: () => import('./tabs/OverviewTab') },
  { id: 'live', label: 'Live Monitoring', icon: 'fa-satellite-dish', load: () => import('./tabs/LiveTab') },
  { id: 'matches', label: 'Matches & Assignments', icon: 'fa-clipboard-list', load: () => import('./tabs/MatchesTab') },
  { id: 'team', label: 'My Officers', icon: 'fa-users', load: () => import('./tabs/TeamTab') },
  { id: 'review', label: 'Review', icon: 'fa-clipboard-check', load: () => import('./tabs/ReviewTab') },
  { id: 'earnings', label: 'Earnings', icon: 'fa-wallet', load: () => import('./tabs/EarningsTab') },
  { id: 'messages', label: 'Messages', icon: 'fa-bell', load: () => import('./tabs/MessagesTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
/** Addresses of the previous dashboard keep working. */
const TAB_ALIASES: Record<string, [TabId, string?]> = {
  dashboard: ['overview'], 'live-monitoring': ['live'], monitoring: ['live'], assignments: ['matches', 'all'], 'match-assignments': ['matches'],
  dcos: ['team'], 'dco-management': ['team'], approvals: ['review'], 'pending-approvals': ['review'], history: ['review', 'history'],
  payouts: ['earnings'], notifications: ['messages', 'notifications'], chat: ['messages', 'chat'], support: ['messages', 'support'],
  profile: ['account'], 'withdrawal-account': ['account', 'bank'], subscription: ['account', 'subscription'],
};

const fromUrl = (): { tab: TabId; view: string } => {
  const params = new URLSearchParams(window.location.search);
  const value = params.get('tab') || window.location.hash.replace(/^#/, '');
  const alias = TAB_ALIASES[value];
  if (alias) return { tab: alias[0], view: params.get('view') || alias[1] || '' };
  const tab = (TAB_IDS as string[]).includes(value) ? (value as TabId) : 'overview';
  return { tab, view: params.get('view') || '' };
};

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

export default function SupervisorApp() {
  const { toasts, addToast, removeToast } = useToast();
  const [auth, setAuth] = useState<{ state: 'checking' | 'ready' | 'error'; uid: string; user: Dict; message?: string }>({ state: 'checking', uid: '', user: {} });
  const [attempt, setAttempt] = useState(0);
  const [route, setRoute] = useState(fromUrl);
  const [requested, setRequested] = useState<SupervisorContextValue['requested']>(() => {
    const start = fromUrl();
    return start.view ? { ...start, nonce: 1 } : null;
  });
  const [visited, setVisited] = useState<TabId[]>(() => [fromUrl().tab]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const known = useRef<Set<string> | null>(null);

  const uid = auth.state === 'ready' ? auth.uid : null;
  const { versions, connection, refresh } = useLiveConnection(uid);
  const { notices, noticesError, setNotices } = useNotices(uid, versions.notification);
  const now = useNow(5000);

  useEffect(() => {
    const controller = new AbortController();
    setAuth({ state: 'checking', uid: '', user: {} });
    apiCall<{ supervisor_id: string; user: Dict }>('/supervisor/session', { signal: controller.signal })
      .then((session) => setAuth({ state: 'ready', uid: session.supervisor_id, user: session.user }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error) || (error instanceof ApiError && error.status === 403)) { redirectToLogin(); return; }
        setAuth({ state: 'error', uid: '', user: {}, message: error instanceof ApiError ? error.message : 'The EnejiStats server could not be reached.' });
      });
    return () => controller.abort();
  }, [attempt]);

  const reloadUser = useCallback(async () => {
    const session = await apiCall<{ supervisor_id: string; user: Dict }>('/supervisor/session');
    setAuth((current) => ({ ...current, user: session.user }));
  }, []);

  const logout = useCallback(() => {
    authApi.logout().catch(() => undefined).then(() => redirectToLogin());
  }, []);

  const goTab = useCallback((tab: TabId, view = '') => {
    setRoute({ tab, view });
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    setRequested((current) => (view ? { tab, view, nonce: (current?.nonce ?? 0) + 1 } : current));
    setSidebarOpen(false);
    const url = new URL(window.location.href);
    if (tab === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    url.searchParams.delete('view');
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

  // A notification that arrives while the dashboard is open is announced once.
  useEffect(() => {
    const ids = notices.map((n) => String(n._id || n.id || ''));
    if (!ids.length) return;
    if (!known.current) { known.current = new Set(ids); return; }
    const fresh = notices.filter((n) => !n.read && !known.current!.has(String(n._id || n.id || '')));
    ids.forEach((id) => known.current!.add(id));
    if (!fresh.length) return;
    const label = first(fresh[0].title, fresh[0].message) || 'New notification';
    addToast(fresh.length > 1 ? `${fresh.length} new notifications. Latest: ${label}` : label, 'info', 7000);
  }, [notices, addToast]);

  const unread = notices.filter((n) => !n.read).length;
  const name = first(auth.user.full_name, auth.user.name, auth.user.email) || 'Supervisor';
  const photo = first(auth.user.photo, auth.user.profileImage);
  const activeTab = route.tab;

  useEffect(() => {
    const label = TABS.find((tab) => tab.id === activeTab)?.label || 'Dashboard';
    document.title = `${unread ? `(${unread}) ` : ''}${label} — Supervisor | EnejiStats`;
  }, [activeTab, unread]);

  const deadlines = useSupervisorDeadlines(uid, versions, goTab);

  const context = useMemo<SupervisorContextValue | null>(() => (uid ? {
    uid, user: auth.user, reloadUser, versions, connection, refresh, notices, noticesError, setNotices,
    toast: addToast, goTab, requested, logout,
  } : null), [uid, auth.user, reloadUser, versions, connection, refresh, notices, noticesError, setNotices, addToast, goTab, requested, logout]);

  if (auth.state === 'checking') return <EnejiLoader variant="page" label="Loading Supervisor Dashboard…" />;
  if (auth.state === 'error' || !context) {
    return (
      <div class="sv-core sv-blocking">
        <div class="card sv-blocking__card">
          <BrandMark />
          <EmptyState tone="error" icon="fa-cloud-bolt" title="Your dashboard could not be loaded"
            hint={auth.message || 'Your supervisor profile could not be retrieved. Nothing is shown until live data is available.'}
            onRetry={() => setAttempt((n) => n + 1)} />
          <button type="button" class="btn btn-outline btn-sm" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
        </div>
      </div>
    );
  }

  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const badges: Partial<Record<TabId, number>> = { messages: unread };
  const feed = connection.state === 'live'
    ? { label: 'Live', title: 'Updates arrive as they happen' }
    : connection.state === 'connecting'
      ? { label: 'Connecting', title: 'Opening the live connection' }
      : { label: 'Reconnecting', title: 'Live connection lost. Checking every 15 seconds.' };

  return (
    <SupervisorContext.Provider value={context}>
      <div class="sv-core sv-chrome">
        <a class="skip-link" href="#sv-content">Skip to content</a>
        <ToastContainer toasts={toasts} removeToast={removeToast} />

        <header class="dashboard-header">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="sv-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">Supervisor Dashboard</span></div>
          <div class="header-right">
            <span class={`sv-feed sv-feed--${connection.state}`} title={`${feed.title}${connection.lastSync ? `. Last update ${timeAgo(new Date(connection.lastSync).toISOString(), now)}` : ''}`} role="status">
              <span class="sv-feed__dot" aria-hidden="true"></span> {feed.label}
            </span>
            <button type="button" class="sv-bell" onClick={() => goTab('messages', 'notifications')} aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
              <i class="fas fa-bell" aria-hidden="true"></i>{unread ? <span class="sv-bell__count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span> : null}
            </button>
            <DeadlineCenter items={deadlines} toast={addToast} />
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> <span class="sv-hide-sm">Logout</span></button>
          </div>
        </header>

        <div class={`nav-overlay ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="sv-sidebar" class={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu">
          <div class="sidebar-header">
            <div class="sidebar-brand"><BrandMark /></div>
            <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
          </div>
          <div class="sidebar-club">
            {photo
              ? <img class="sidebar-club-badge sv-avatar" src={photo} alt={`${name} photo`} decoding="async" />
              : <div class="sidebar-club-badge sv-avatar sv-avatar--initials" aria-hidden="true">{initials(name)}</div>}
            <div class="sidebar-club-name">{name}</div>
            <div class="sidebar-club-cat">{context.uid}{auth.user.tier ? ` · Tier ${auth.user.tier}` : ''}</div>
            <span class="sidebar-verified"><i class="fas fa-shield-halved" aria-hidden="true"></i> Supervisor</span>
          </div>
          <div class="sidebar-nav">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" class={`sidebar-nav-item ${activeTab === tab.id ? 'active' : ''}`} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i>
                <span>{tab.label}</span>
                {badges[tab.id] ? <span class="notif-badge" aria-label={`${badges[tab.id]} unread`}>{badges[tab.id]}</span> : null}
              </button>
            ))}
            <button type="button" class="sidebar-nav-item" onClick={logout}>
              <i class="fas fa-sign-out-alt" aria-hidden="true"></i><span>Logout</span>
            </button>
          </div>
          <div class="sidebar-footer">© {new Date().getFullYear()} EnejiStats</div>
        </nav>
      </div>

      <main class="sv-main">
        <div class="sv-core sv-chrome">
          <div class="tab-bar" role="tablist" aria-label="Dashboard sections">
            {TABS.map((tab) => (
              <button key={tab.id} type="button" role="tab" id={`sv-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls="sv-content" class={`tab-btn ${activeTab === tab.id ? 'active' : ''}`} onClick={() => goTab(tab.id)}>
                <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tab.label}
                {badges[tab.id] ? <span class="tab-count">{badges[tab.id]}</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div class="sv-page" id="sv-content" role="tabpanel" aria-labelledby={`sv-tab-${current.id}`} tabIndex={-1}>
          {TABS.filter((tab) => tab.id === activeTab || visited.includes(tab.id)).map((tab) => (
            <section key={tab.id} class="sv-tab sv-core" hidden={tab.id !== activeTab} data-tab={tab.id}>
              <LazyTab tab={tab} active={tab.id === activeTab} />
            </section>
          ))}
        </div>
      </main>
    </SupervisorContext.Provider>
  );
}
