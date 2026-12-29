/**
 * AgentApp — session, routing and shared state of the agent dashboard.
 * Access is enforced by the FastAPI routes; this shell only restores the session and lays out the tabs.
 */
import type { ComponentType } from 'preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { agentApi, authApi, isAbortError, notificationApi, redirectToLogin, readSessionToken } from './api';
import EnejiLoader from './components/EnejiLoader';
import type { PaymentResume, PaymentWizardProps } from './components/PaymentWizard';
import Shell, { BlockingError, type TabDef } from './components/Shell';
import { ToastContainer, useToast } from './components/Toast';
import { first } from './lib/format';
import { DashContext, usePolling, useRoute, useSession, type DashContextValue } from './state/useDash';
import { useLiveChannel, useLiveRefresh } from './lib/live';
import type { PaymentKind } from './types';
import DeadlineCenter from './components/DeadlineCenter';
import { useAgentDeadlines } from './lib/deadlines';

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-house', load: () => import('./tabs/OverviewTab') },
  { id: 'players', label: 'My Players', icon: 'fa-users', load: () => import('./tabs/PlayersTab') },
  { id: 'find', label: 'Find Players', icon: 'fa-magnifying-glass', load: () => import('./tabs/FindTab') },
  { id: 'contracts', label: 'Contracts', icon: 'fa-file-signature', load: () => import('./tabs/ContractsTab') },
  { id: 'reports', label: 'Reports', icon: 'fa-chart-line', load: () => import('./tabs/ReportsTab') },
  { id: 'subscription', label: 'Subscription & Tokens', icon: 'fa-credit-card', load: () => import('./tabs/SubscriptionTab') },
  { id: 'notifications', label: 'Notifications', icon: 'fa-bell', load: () => import('./tabs/NotificationsTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
/** Addresses of the previous dashboard keep working. */
const ALIASES: Record<string, [string, string?]> = {
  dashboard: ['overview'], profile: ['account'], settings: ['account'], roster: ['players'], discovery: ['find'],
  'find-players': ['find'], search: ['find'], proposals: ['contracts', 'proposals'], tokens: ['subscription'], billing: ['subscription'],
  assignments: ['players'],
};

export default function AgentApp() {
  const { toasts, addToast, removeToast } = useToast();
  const { session, retry, reloadUser } = useSession(['agent'], ['agent_id']);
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

  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const logout = useCallback(() => { authApi.logout().catch(() => undefined).then(() => redirectToLogin()); }, []);

  // Header badge and wallet: read on start, when something changes, and once a minute while visible.
  const [tick, setTick] = useState(0);
  usePolling(() => setTick((n) => n + 1), 60000, !!uid);
  // Live updates: one socket for the dashboard. Every list reloads itself (state/useLoad.ts); the header counters reload here.
  useLiveChannel(uid || null, readSessionToken);
  useLiveRefresh(() => setTick((n) => n + 1), { enabled: !!uid, whileEditing: true });
  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    notificationApi.list(uid, controller.signal).then((data) => setUnread(data.unreadCount || 0)).catch((error) => { if (!isAbortError(error)) setUnread((n) => n); });
    agentApi.tokens(uid, controller.signal).then((wallet) => setBalance(Number(wallet.balance) || 0)).catch(() => undefined);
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

  const deadlines = useAgentDeadlines(session.user, goTab);

  const context = useMemo<DashContextValue | null>(() => (uid ? {
    uid, user: session.user, reloadUser, toast: addToast, goTab, requested, version, refresh, unread, setUnread,
    openWizard, logout,
  } : null), [uid, session.user, reloadUser, addToast, goTab, requested, version, refresh, unread, logout]);

  if (session.state === 'checking') return <EnejiLoader variant="page" label="Loading Agent Dashboard…" />;
  if (session.state === 'error' || !context) return <BlockingError message={session.message} onRetry={retry} onLogout={logout} />;

  const user = session.user;
  const name = first(user.name, user.full_name, [user.first_name, user.last_name].filter(Boolean).join(' '), user.email) || 'Agent';
  const low = balance !== null && balance < 3;

  return (
    <DashContext.Provider value={context}>
      <div class="ag-core"><ToastContainer toasts={toasts} removeToast={removeToast} /></div>
      <Shell title="Agent Dashboard" roleLabel={user.is_verified || user.isVerified ? 'Verified Agent' : 'Agent'} roleIcon="fa-user-tie"
        name={name} photo={first(user.photo_url, user.photoUrl, user.avatar)} idLine={uid}
        tabs={TABS} active={route.tab} visited={visited} badges={{ notifications: unread }} unread={unread} notificationsTab="notifications"
        onTab={goTab} onLogout={logout}
        headerExtra={<DeadlineCenter items={deadlines} toast={addToast} />}
        sidebarExtra={(
          <button type="button" class={`sidebar-token-widget ${balance === 0 ? 'empty' : low ? 'low' : ''}`} onClick={() => setWizard('TOKEN_PURCHASE')} aria-label={`${balance ?? 0} tokens. Top up`}>
            <div class="sidebar-token-label">Token balance</div>
            <div class="sidebar-token-balance">{balance === null ? '—' : balance.toLocaleString()}</div>
            <div class="sidebar-token-topup"><i class="fas fa-plus-circle" aria-hidden="true"></i> Top up</div>
          </button>
        )}>
        {wizard && !Wizard ? <div class="modal-overlay"><EnejiLoader variant="inline" label="Opening secure payment…" /></div> : null}
        {wizard && Wizard ? (
          <Wizard key={wizardResume?.reference || wizardResume?.plan || 'new'} type={wizard} role="AGENT" resume={wizardResume} onClose={() => { setWizard(null); setWizardResume(null); refresh(); }}
            onComplete={() => { addToast('Payment submitted. It will be confirmed shortly.', 'success'); refresh(); }}
            onError={(message, type) => addToast(message, type)} onCopy={() => addToast('Copied to clipboard', 'success', 2000)} />
        ) : null}
      </Shell>
    </DashContext.Provider>
  );
}
