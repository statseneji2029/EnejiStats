/**
 * AdminApp — layout shell and internal router for the admin dashboard.
 *
 * Responsibilities: restore the session, render the header, menu and tab bar,
 * keep the "work waiting" counters fresh and lazy-load each tab as its own
 * chunk. Every section is a native tab — there are no iframes.
 * Access is enforced by the FastAPI routes; the checks here only decide
 * where to send the visitor.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, redirectToLogin } from './api';
import BrandMark from './components/BrandMark';
import EmptyState from './components/EmptyState';
import EnejiLoader from './components/EnejiLoader';
import { ToastContainer, useToast } from './components/Toast';
import { human, initials, personName } from './lib/format';
import { AdminContext, useWorkQueue, type AdminContextValue } from './state/useAdmin';
import { useAdminSocket, useNotifications } from './state/useNotifications';
import type { AdminUser, TabId, WorkQueue } from './types';
import ThemeToggle from './components/ThemeToggle';
import DeadlineCenter from './components/DeadlineCenter';
import { useAdminDeadlines } from './lib/deadlines';

interface TabDef { id: TabId; label: string; icon: string; load: () => Promise<{ default: ComponentType<any> }>; count?: (queue: WorkQueue) => number; }

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-chart-pie', load: () => import('./tabs/OverviewTab') },
  { id: 'users', label: 'Users', icon: 'fa-users', load: () => import('./tabs/UsersTab'), count: (q) => q.approvals + q.background + q.deletions },
  { id: 'finance', label: 'Finance', icon: 'fa-wallet', load: () => import('./tabs/FinanceTab'), count: (q) => q.payments + q.payouts },
  { id: 'operations', label: 'Operations', icon: 'fa-list-check', load: () => import('./tabs/OperationsTab') },
  { id: 'match-centre', label: 'Match Centre', icon: 'fa-futbol', load: () => import('./tabs/MatchCentreTab') },
  { id: 'messages', label: 'Messages', icon: 'fa-comments', load: () => import('./tabs/MessagesTab'), count: (q) => q.tickets },
  { id: 'settings', label: 'Settings', icon: 'fa-sliders', load: () => import('./tabs/SettingsTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id) as string[];
const INACTIVITY_MS = 15 * 60 * 1000;

/** Addresses used by the previous admin console (?page=…) keep opening the matching section. */
const LEGACY_PAGES: Record<string, [TabId, string?]> = {
  overview: ['overview'], dashboard: ['overview'],
  users: ['users', 'all'], approvals: ['users', 'approvals'], deletions: ['users', 'deletions'], 'account-deletions': ['users', 'deletions'], 'deletion-requests': ['users', 'deletions'], staff: ['users', 'staff'], 'sub-admins': ['users', 'staff'],
  background: ['users', 'background'], 'bg-checks': ['users', 'background'], 'background-checks': ['users', 'background'],
  payments: ['finance', 'payments'], 'payment-intents': ['finance', 'payments'], receipts: ['finance', 'payments'],
  subscriptions: ['finance', 'subscriptions'], trials: ['finance', 'subscriptions'], payouts: ['finance', 'payouts'], tokens: ['finance', 'tokens'],
  stats: ['operations', 'stats'], 'stats-requests': ['operations', 'stats'], assignments: ['operations', 'assignments'],
  tiers: ['operations', 'tiers'], 'dco-tier': ['operations', 'tiers'], 'dco-tiers': ['operations', 'tiers'],
  matches: ['match-centre'], 'match-centre': ['match-centre'],
  broadcasts: ['messages', 'broadcasts'], messages: ['messages', 'broadcasts'], support: ['messages', 'support'],
  settings: ['settings'], bank: ['settings', 'bank'], banks: ['settings', 'bank'], 'bank-accounts': ['settings', 'bank'],
};

const routeFromUrl = (): { tab: TabId; view: string } => {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab') || '';
  if (TAB_IDS.includes(tab)) return { tab: tab as TabId, view: params.get('view') || '' };
  const legacy = LEGACY_PAGES[(params.get('page') || '').toLowerCase()];
  return legacy ? { tab: legacy[0], view: legacy[1] || '' } : { tab: 'overview', view: '' };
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

export default function AdminApp() {
  const { toasts, addToast, removeToast } = useToast();
  const [auth, setAuth] = useState<{ state: 'checking' | 'ready' | 'error'; admin: AdminUser | null; message?: string }>({ state: 'checking', admin: null });
  const [authAttempt, setAuthAttempt] = useState(0);
  const initial = useRef(routeFromUrl()).current;
  const [activeTab, setActiveTab] = useState<TabId>(initial.tab);
  const [visited, setVisited] = useState<TabId[]>([initial.tab]);
  const [requestedView, setRequestedView] = useState<AdminContextValue['requestedView']>(initial.view ? { tab: initial.tab, view: initial.view, nonce: 0 } : null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const { queue, refreshQueue } = useWorkQueue(auth.state === 'ready');
  const { unread } = useNotifications(auth.state === 'ready');
  useAdminSocket(auth.state === 'ready');

  /* ── Session ─────────────────────────────────────────────── */
  useEffect(() => {
    const controller = new AbortController();
    setAuth({ state: 'checking', admin: null });
    authApi.me(controller.signal)
      .then((me) => {
        if (String(me?.role || '').toLowerCase() !== 'admin') { redirectToLogin(); return; }
        setAuth({ state: 'ready', admin: me });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) { redirectToLogin(); return; }
        setAuth({ state: 'error', admin: null, message: error instanceof ApiError ? error.message : 'The EnejiStats server could not be reached.' });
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
  const goTab = useCallback((tab: TabId, view?: string) => {
    setActiveTab(tab);
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    if (view) setRequestedView((current) => ({ tab, view, nonce: (current?.nonce ?? 0) + 1 }));
    setSidebarOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('page');
    if (tab === 'overview') url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    if (view) url.searchParams.set('view', view); else url.searchParams.delete('view');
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

  useEffect(() => {
    const label = TABS.find((tab) => tab.id === activeTab)?.label || 'Dashboard';
    document.title = `${label} — Admin Dashboard | EnejiStats`;
  }, [activeTab]);

  const deadlines = useAdminDeadlines(auth.state === 'ready', goTab);

  const context = useMemo<AdminContextValue | null>(() => (auth.admin ? {
    admin: auth.admin, toast: addToast, goTab, requestedView, queue, refreshQueue,
  } : null), [auth.admin, addToast, goTab, requestedView, queue, refreshQueue]);

  /* ── Blocking states ─────────────────────────────────────── */
  if (auth.state === 'checking') return <div class="ad-core"><EnejiLoader variant="page" label="Loading Admin Dashboard…" /></div>;
  if (auth.state === 'error' || !context || !auth.admin) {
    return (
      <div class="ad-core ad-blocking">
        <div class="card ad-blocking__card">
          <BrandMark />
          <EmptyState tone="error" icon="fa-cloud-bolt" title="The dashboard could not be loaded"
            hint={auth.message || 'Your administrator session could not be confirmed. Nothing is shown until live data is available.'}
            onRetry={() => setAuthAttempt((n) => n + 1)} />
          <button type="button" class="btn btn-outline btn-sm" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Sign out</button>
        </div>
      </div>
    );
  }

  const adminName = personName(auth.admin, 'Administrator');
  const current = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const waiting = queue.payments + queue.approvals + queue.payouts + queue.tickets + queue.background + queue.deletions;

  return (
    <AdminContext.Provider value={context}>
      <div class="ad-core ad-shell">
        <a class="skip-link" href="#ad-content">Skip to content</a>
        <ToastContainer toasts={toasts} removeToast={removeToast} />

        <header class="dashboard-header ad-chrome">
          <button type="button" class="nav-toggle" ref={menuButton} aria-label="Open menu" aria-expanded={sidebarOpen} aria-controls="ad-sidebar" onClick={() => setSidebarOpen((open) => !open)}><i class="fas fa-bars" aria-hidden="true"></i></button>
          <div class="header-logo"><BrandMark /> <span class="header-label">Admin Dashboard</span></div>
          <div class="header-right">
            {waiting > 0 ? (
              <button type="button" class="header-queue" onClick={() => goTab('overview')} title="Items waiting for review">
                <i class="fas fa-inbox" aria-hidden="true"></i> <span>{waiting}</span><span class="sr-only"> items waiting for review</span>
              </button>
            ) : null}
            <button type="button" class="header-queue" onClick={() => goTab('messages', 'notifications')} title="Notifications" aria-label={unread ? `${unread} unread notifications` : 'Notifications'}>
              <i class="fas fa-bell" aria-hidden="true"></i>{unread ? <span aria-hidden="true"> {unread}</span> : null}
            </button>
            <DeadlineCenter items={deadlines} toast={addToast} />
            <ThemeToggle />
            <button type="button" class="header-logout" onClick={() => { void logout(); }}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Logout</button>
          </div>
        </header>

        <div class={`nav-overlay ad-chrome ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}></div>

        <nav id="ad-sidebar" class={`sidebar ad-chrome ${sidebarOpen ? 'open' : ''}`} aria-label="Dashboard menu">
          <div class="sidebar-header">
            <div class="sidebar-brand"><BrandMark /></div>
            <div class="sidebar-tagline">Africa's Football Intelligence Platform</div>
          </div>
          <div class="sidebar-admin">
            <span class="sidebar-admin__avatar" aria-hidden="true">{initials(adminName)}</span>
            <div class="sidebar-admin__name">{adminName}</div>
            <div class="sidebar-admin__role"><i class="fas fa-shield-halved" aria-hidden="true"></i> {human(auth.admin.role || 'admin')}</div>
            {auth.admin.email ? <div class="sidebar-admin__email">{auth.admin.email}</div> : null}
          </div>
          <div class="sidebar-nav">
            {TABS.map((tab) => {
              const count = tab.count?.(queue) ?? 0;
              return (
                <button key={tab.id} type="button" class={`sidebar-nav-item ${activeTab === tab.id ? 'active' : ''}`} aria-current={activeTab === tab.id ? 'page' : undefined} onClick={() => goTab(tab.id)}>
                  <i class={`fas ${tab.icon}`} aria-hidden="true"></i>
                  <span>{tab.label}</span>
                  {count > 0 ? <span class="notif-badge" aria-label={`${count} waiting`}>{count}</span> : null}
                </button>
              );
            })}
            <button type="button" class="sidebar-nav-item" onClick={() => { void logout(); }}>
              <i class="fas fa-sign-out-alt" aria-hidden="true"></i><span>Logout</span>
            </button>
          </div>
          <div class="sidebar-footer">© {new Date().getFullYear()} EnejiStats</div>
        </nav>

        <main class="ad-main">
          <div class="tab-bar ad-chrome" role="tablist" aria-label="Dashboard sections">
            {TABS.map((tab) => {
              const count = tab.count?.(queue) ?? 0;
              return (
                <button key={tab.id} type="button" role="tab" id={`ad-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls="ad-content" class={`tab-btn ${activeTab === tab.id ? 'active' : ''}`} onClick={() => goTab(tab.id)}>
                  <i class={`fas ${tab.icon}`} aria-hidden="true"></i> {tab.label}
                  {count > 0 ? <span class="tab-count" aria-label={`${count} waiting`}>{count}</span> : null}
                </button>
              );
            })}
          </div>

          <div class="ad-page" id="ad-content" role="tabpanel" aria-labelledby={`ad-tab-${current.id}`} tabIndex={-1}>
            {/* Visited tabs stay mounted so forms and filters survive a tab switch. */}
            {TABS.filter((tab) => tab.id === activeTab || visited.includes(tab.id)).map((tab) => (
              <section key={tab.id} class="ad-tab" hidden={tab.id !== activeTab} data-tab={tab.id}>
                <LazyTab tab={tab} active={tab.id === activeTab} />
              </section>
            ))}
          </div>
        </main>
      </div>
    </AdminContext.Provider>
  );
}
