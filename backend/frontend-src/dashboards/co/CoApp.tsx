/**
 * CoApp — session, routing and shared state of the Communications Officer dashboard.
 * Access is enforced by the FastAPI routes (communication_officer role only).
 */
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { authApi, coApi, redirectToLogin, readSessionToken } from './api';
import EnejiLoader from './components/EnejiLoader';
import Shell, { BlockingError, type TabDef } from './components/Shell';
import { ToastContainer, useToast } from './components/Toast';
import { first } from './lib/format';
import { DashContext, usePolling, useRoute, useSession, type DashContextValue } from './state/useDash';
import { useLiveChannel, useLiveRefresh } from './lib/live';
import type { Dict } from './types';
import DeadlineCenter from './components/DeadlineCenter';
import { useCoDeadlines } from './lib/deadlines';

const TABS: TabDef[] = [
  { id: 'overview', label: 'Overview', icon: 'fa-house', load: () => import('./tabs/OverviewTab') },
  { id: 'pages', label: 'Website Pages', icon: 'fa-file-pen', load: () => import('./tabs/PagesTab') },
  { id: 'competitions', label: 'Competitions', icon: 'fa-trophy', load: () => import('./tabs/CompetitionsTab') },
  { id: 'announcements', label: 'Announcements', icon: 'fa-bullhorn', load: () => import('./tabs/AnnouncementsTab') },
  { id: 'care', label: 'Customer Care', icon: 'fa-headset', load: () => import('./tabs/CareTab') },
  { id: 'analytics', label: 'Analytics', icon: 'fa-chart-column', load: () => import('./tabs/AnalyticsTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const ALIASES: Record<string, [string, string?]> = {
  dashboard: ['overview'], content: ['pages'], 'page-content': ['pages'], cms: ['pages'], 'customer-care': ['care'], tickets: ['care'],
  settings: ['account'], profile: ['account'],
};

export default function CoApp() {
  const { toasts, addToast, removeToast } = useToast();
  const { session, retry, reloadUser } = useSession(['communication_officer'], ['co_id']);
  const { route, visited, requested, goTab } = useRoute(TAB_IDS, ALIASES);
  const [version, setVersion] = useState(0);
  const [profile, setProfile] = useState<Dict>({});
  const [pending, setPending] = useState(0);
  const uid = session.state === 'ready' ? session.uid : '';

  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const logout = useCallback(() => { authApi.logout().catch(() => undefined).then(() => redirectToLogin()); }, []);

  const [tick, setTick] = useState(0);
  usePolling(() => setTick((n) => n + 1), 90000, !!uid);
  // Live updates: one socket for the dashboard. Every list reloads itself (state/useLoad.ts); the header counters reload here.
  useLiveChannel(uid || null, readSessionToken);
  useLiveRefresh(() => setTick((n) => n + 1), { enabled: !!uid, whileEditing: true });
  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    coApi.me(controller.signal).then(setProfile).catch(() => undefined);
    coApi.overview(controller.signal).then((data) => setPending(Number(data.carePending) || 0)).catch(() => undefined);
    return () => controller.abort();
  }, [uid, version, tick]);

  const user = useMemo(() => ({ ...session.user, ...profile }), [session.user, profile]);
  const deadlines = useCoDeadlines(session.state === 'ready', version, goTab);

  const context = useMemo<DashContextValue | null>(() => (uid ? {
    uid, user, reloadUser, toast: addToast, goTab, requested, version, refresh, unread: pending, setUnread: setPending, openWizard: () => undefined, logout,
  } : null), [uid, user, reloadUser, addToast, goTab, requested, version, refresh, pending, logout]);

  if (session.state === 'checking') return <EnejiLoader variant="page" label="Loading Communications Dashboard…" />;
  if (session.state === 'error' || !context) return <BlockingError message={session.message} onRetry={retry} onLogout={logout} />;

  const name = first(user.name, user.full_name, [user.first_name, user.last_name].filter(Boolean).join(' '), user.email) || 'Communications Officer';
  return (
    <DashContext.Provider value={context}>
      <div class="co-core"><ToastContainer toasts={toasts} removeToast={removeToast} /></div>
      <Shell title="Communications Dashboard" roleLabel="Communications Officer" roleIcon="fa-bullhorn" name={name} photo={first(user.photo, user.avatar)} idLine={uid}
        tabs={TABS} active={route.tab} visited={visited} badges={{ care: pending }} onTab={goTab} onLogout={logout}
        headerExtra={<DeadlineCenter items={deadlines} toast={addToast} />} />
    </DashContext.Provider>
  );
}
