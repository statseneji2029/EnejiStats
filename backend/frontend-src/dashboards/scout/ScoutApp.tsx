/**
 * ScoutApp — session, routing and shared state of the scout dashboard.
 * Access is enforced by the FastAPI routes; this shell restores the session and lays out the tabs.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { authApi, notificationApi, redirectToLogin, scoutApi, readSessionToken } from './api';
import EnejiLoader from './components/EnejiLoader';
import type { PaymentResume, PaymentWizardProps } from './components/PaymentWizard';
import Shell, { BlockingError, type TabDef } from './components/Shell';
import { ToastContainer, useToast } from './components/Toast';
import { first } from './lib/format';
import { DashContext, usePolling, useRoute, useSession, type DashContextValue } from './state/useDash';
import { useLiveChannel, useLiveRefresh } from './lib/live';
import { ScoutContext, useScoutWorkspace } from './state/useScout';
import type { PaymentKind } from './types';
import DeadlineCenter from './components/DeadlineCenter';
import { useScoutDeadlines } from './lib/deadlines';

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-house', load: () => import('./tabs/OverviewTab') },
  { id: 'players', label: 'Find Players', icon: 'fa-user-group', load: () => import('./tabs/PlayersTab') },
  { id: 'clubs', label: 'Find Clubs', icon: 'fa-shield-halved', load: () => import('./tabs/ClubsTab') },
  { id: 'watchlist', label: 'Watchlist', icon: 'fa-star', load: () => import('./tabs/WatchlistTab') },
  { id: 'compare', label: 'Compare', icon: 'fa-scale-balanced', load: () => import('./tabs/CompareTab') },
  { id: 'reports', label: 'Reports', icon: 'fa-file-lines', load: () => import('./tabs/ReportsTab') },
  { id: 'subscription', label: 'Subscription & Tokens', icon: 'fa-credit-card', load: () => import('./tabs/SubscriptionTab') },
  { id: 'notifications', label: 'Notifications', icon: 'fa-bell', load: () => import('./tabs/NotificationsTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const ALIASES: Record<string, [string, string?]> = {
  dashboard: ['overview'], search: ['players'], 'search-players': ['players'], 'search-clubs': ['clubs'], comparison: ['compare'],
  profile: ['account'], settings: ['account', 'settings'], tokens: ['subscription'], billing: ['subscription'],
};

export default function ScoutApp() {
  const { toasts, addToast, removeToast } = useToast();
  const { session, retry, reloadUser } = useSession(['scout'], ['scout_id']);
  const { route, visited, requested, goTab } = useRoute(TAB_IDS, ALIASES);
  const [version, setVersion] = useState(0);
  const [unread, setUnread] = useState(0);
  const [balance, setBalance] = useState<number | null>(null);
  const [wizard, setWizard] = useState<PaymentKind | null>(null);
  /** Set when the wizard continues a payment that was started earlier (Payments in progress). */
  const [wizardResume, setWizardResume] = useState<PaymentResume | null>(null);
  const openWizard = useCallback((kind: PaymentKind, resume?: PaymentResume) => { setWizardResume(resume ?? null); setWizard(kind); }, []);
  const [Wizard, setWizardComponent] = useState<ComponentType<PaymentWizardProps> | null>(null);
  const uid = session.state === 'ready' ? session.uid : '';
  const workspace = useScoutWorkspace(uid, addToast, version);

  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const logout = useCallback(() => { authApi.logout().catch(() => undefined).then(() => redirectToLogin()); }, []);

  const [tick, setTick] = useState(0);
  usePolling(() => setTick((n) => n + 1), 60000, !!uid);
  // Live updates: one socket for the dashboard. Every list reloads itself (state/useLoad.ts); the header counters reload here.
  useLiveChannel(uid || null, readSessionToken);
  useLiveRefresh(() => setTick((n) => n + 1), { enabled: !!uid, whileEditing: true });
  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    notificationApi.list(uid, controller.signal).then((data) => setUnread(Number(data.unread_count) || 0)).catch(() => undefined);
    scoutApi.profile(uid, controller.signal).then((data) => setBalance(Number(data.profile?.token_balance) || 0)).catch(() => undefined);
    return () => controller.abort();
  }, [uid, version, tick]);

  useEffect(() => {
    if (!wizard || Wizard) return undefined;
    let live = true;
    import('./components/PaymentWizard')
      .then((module) => { if (live) setWizardComponent(() => module.default); })
      .catch(() => { if (live) { setWizard(null); addToast('The payment window could not be opened. Check your connection and try again.', 'error'); } });
    return () => { live = false; };
  }, [wizard, Wizard, addToast]);

  const deadlines = useScoutDeadlines(session.user, goTab);

  const context = useMemo<DashContextValue | null>(() => (uid ? {
    uid, user: session.user, reloadUser, toast: addToast, goTab, requested, version, refresh, unread, setUnread, openWizard, logout,
  } : null), [uid, session.user, reloadUser, addToast, goTab, requested, version, refresh, unread, logout]);

  if (session.state === 'checking') return <EnejiLoader variant="page" label="Loading Scout Dashboard…" />;
  if (session.state === 'error' || !context) return <BlockingError message={session.message} onRetry={retry} onLogout={logout} />;

  const user = session.user;
  const name = first(user.full_name, user.name, user.email) || 'Scout';
  return (
    <DashContext.Provider value={context}>
      <ScoutContext.Provider value={workspace}>
        <div class="sc-core"><ToastContainer toasts={toasts} removeToast={removeToast} /></div>
        <Shell title="Scout Dashboard" roleLabel={user.is_verified ? 'Verified Scout' : 'Scout'} roleIcon="fa-binoculars"
          name={name} photo={first(user.avatar, user.photo_url, user.photo)} idLine={uid}
          tabs={TABS} active={route.tab} visited={visited} unread={unread} notificationsTab="notifications"
          badges={{ notifications: unread, compare: workspace.compare.length, watchlist: workspace.watchlist?.length ?? 0 }}
          onTab={goTab} onLogout={logout}
        headerExtra={<DeadlineCenter items={deadlines} toast={addToast} />}
          sidebarExtra={(
            <button type="button" class={`sidebar-token-widget ${balance === 0 ? 'empty' : balance !== null && balance < 3 ? 'low' : ''}`} onClick={() => setWizard('TOKEN_PURCHASE')} aria-label={`${balance ?? 0} tokens. Top up`}>
              <div class="sidebar-token-label">Token balance</div>
              <div class="sidebar-token-balance">{balance === null ? '—' : balance.toLocaleString()}</div>
              <div class="sidebar-token-topup"><i class="fas fa-plus-circle" aria-hidden="true"></i> Top up</div>
            </button>
          )}>
          {workspace.compare.length && route.tab !== 'compare' ? (
            <div class="sc-core sc-tray no-print" role="status">
              <span><i class="fas fa-scale-balanced" aria-hidden="true"></i> {workspace.compare.length} player{workspace.compare.length === 1 ? '' : 's'} selected</span>
              <button type="button" class="btn btn-white btn-sm" onClick={() => goTab('compare')}>Compare</button>
              <button type="button" class="sc-tray__clear" onClick={workspace.clearCompare} aria-label="Clear comparison">×</button>
            </div>
          ) : null}
          {wizard && !Wizard ? <div class="modal-overlay"><EnejiLoader variant="inline" label="Opening secure payment…" /></div> : null}
          {wizard && Wizard ? (
            <Wizard key={wizardResume?.reference || wizardResume?.plan || 'new'} type={wizard} role="SCOUT" resume={wizardResume} onClose={() => { setWizard(null); setWizardResume(null); refresh(); }}
              onComplete={() => { addToast('Payment submitted. It will be confirmed shortly.', 'success'); refresh(); }}
              onError={(message, type) => addToast(message, type)} onCopy={() => addToast('Copied to clipboard', 'success', 2000)} />
          ) : null}
        </Shell>
      </ScoutContext.Provider>
    </DashContext.Provider>
  );
}
