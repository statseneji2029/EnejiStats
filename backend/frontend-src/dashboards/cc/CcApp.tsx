/**
 * CcApp — session, routing and the shared support desk of the Customer Care dashboard.
 * Access is enforced by the FastAPI routes (customer_care role only).
 */
import { useCallback, useMemo, useState } from 'preact/hooks';
import { authApi, readSessionToken, redirectToLogin } from './api';
import EnejiLoader from './components/EnejiLoader';
import Shell, { BlockingError, type TabDef } from './components/Shell';
import { ToastContainer, useToast } from './components/Toast';
import { first } from './lib/format';
import { useLiveChannel } from './lib/live';
import { DashContext, useRoute, useSession, type DashContextValue } from './state/useDash';
import { DeskContext, useDeskStore } from './state/useDesk';
import type { Availability, Dict } from './types';

const TABS: TabDef[] = [
  { id: 'desk', label: 'Desk', icon: 'fa-house', load: () => import('./tabs/DeskTab') },
  { id: 'queue', label: 'Queue', icon: 'fa-inbox', load: () => import('./tabs/QueueTab') },
  { id: 'chats', label: 'My Conversations', icon: 'fa-comments', load: () => import('./tabs/ChatsTab') },
  { id: 'history', label: 'History', icon: 'fa-clock-rotate-left', load: () => import('./tabs/HistoryTab') },
  { id: 'account', label: 'Account', icon: 'fa-user-gear', load: () => import('./tabs/AccountTab') },
];
const TAB_IDS = TABS.map((tab) => tab.id);
const ALIASES: Record<string, [string, string?]> = { overview: ['desk'], dashboard: ['desk'], tickets: ['queue'], 'live-chat': ['chats'], chat: ['chats'], settings: ['account'], profile: ['account'] };
const AVAILABILITY: { value: Availability; label: string }[] = [{ value: 'online', label: 'Online' }, { value: 'away', label: 'Away' }, { value: 'offline', label: 'Offline' }];

export default function CcApp() {
  const { toasts, addToast, removeToast } = useToast();
  const { session, retry, reloadUser } = useSession(['customer_care', 'cc', 'cc_agent'], ['cc_id']);
  const { route, visited, requested, goTab } = useRoute(TAB_IDS, ALIASES);
  const [version, setVersion] = useState(0);
  const uid = session.state === 'ready' ? session.uid : '';
  // Live updates: one socket for the dashboard (queue, conversations and lists reload themselves).
  useLiveChannel(uid || null, readSessionToken);
  const desk = useDeskStore(uid, addToast, version);

  const refresh = useCallback(() => setVersion((n) => n + 1), []);
  const logout = useCallback(() => {
    // Going offline first keeps the queue honest for the rest of the team.
    const leave = desk.profile && desk.profile.status !== 'offline' ? desk.setAvailability('offline').catch(() => undefined) : Promise.resolve();
    void leave.then(() => authApi.logout().catch(() => undefined)).then(() => redirectToLogin());
  }, [desk]);

  const waiting = desk.queue?.length ?? 0;
  const user = useMemo<Dict>(() => ({ ...session.user, ...(desk.profile ?? {}) }), [session.user, desk.profile]);
  const context = useMemo<DashContextValue | null>(() => (uid ? {
    uid, user, reloadUser, toast: addToast, goTab, requested, version, refresh, unread: waiting, setUnread: () => undefined, openWizard: () => undefined, logout,
  } : null), [uid, user, reloadUser, addToast, goTab, requested, version, refresh, waiting, logout]);

  if (session.state === 'checking') return <EnejiLoader variant="page" label="Loading Customer Care Dashboard…" />;
  if (session.state === 'error' || !context) return <BlockingError message={session.message} onRetry={retry} onLogout={logout} />;

  const name = first(user.name, user.full_name, user.email) || 'Customer Care';
  const status = desk.profile?.status ?? 'offline';
  return (
    <DashContext.Provider value={context}>
      <DeskContext.Provider value={desk}>
        <div class="cc-core"><ToastContainer toasts={toasts} removeToast={removeToast} /></div>
        <Shell title="Customer Care" roleLabel="Customer Care" roleIcon="fa-headset" name={name} photo={first(user.photo, user.avatar)} idLine={uid}
          tabs={TABS} active={route.tab} visited={visited} badges={{ queue: waiting, chats: desk.chats?.length ?? 0 }} unread={waiting} onTab={goTab} onLogout={logout}
          headerExtra={(
            <label class={`cc-availability cc-availability--${status}`}>
              <span class="cc-availability__dot" aria-hidden="true"></span>
              <span class="sr-only">Your availability</span>
              <select value={status} disabled={!desk.profile || desk.availabilityBusy} onChange={(event) => { void desk.setAvailability(event.currentTarget.value as Availability); }}>
                {AVAILABILITY.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </label>
          )} />
      </DeskContext.Provider>
    </DashContext.Provider>
  );
}
