/**
 * Dashboard store: the signed-in officer, their assignments and notifications.
 * Data is refreshed every 30 seconds while the page is visible, and at once when the
 * server pushes a notification over the member WebSocket (/ws/member/{id}).
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError, notificationApi, profileApi, readSessionToken, trackerApi } from '../api';
import { useLiveChannel, useLiveRefresh } from '../lib/live';
import { normalizeAssignment } from '../tabs/assignments/logic';
import type { Assignment, DcoNotification, DcoUser, Dict, TabId, ToastFn } from '../types';

export type Scope = 'user' | 'assignments' | 'notifications' | 'metrics';
export const SCOPE_LABELS: Record<Scope, string> = { user: 'Profile', assignments: 'Assignments', notifications: 'Notifications', metrics: 'Activity summary' };
const REFRESH_MS = 30000;

export interface DcoData { user: DcoUser | null; assignments: Assignment[]; notifications: DcoNotification[]; metrics: Dict; }
export interface DcoStore { data: DcoData; status: 'loading' | 'ready' | 'error'; failed: Scope[]; reload: (scopes?: Scope[]) => Promise<void>; }

/** The work mounted on the tracker: one whole-match assignment, or up to three players of one fixture. */
export interface TrackerSession { mode: 'club' | 'player'; assignmentIds: string[]; nonce: number; }

export interface DcoContextValue extends DcoStore {
  uid: string;
  toast: ToastFn;
  goTab: (tab: TabId, subTab?: string) => void;
  requestedSubTab: string | null;
  session: TrackerSession | null;
  openTracker: (mode: 'club' | 'player', assignmentIds: string[]) => void;
  closeTracker: () => void;
  /** True while a match is being tracked: leaving the tracker asks first. */
  setTrackerBusy: (busy: boolean) => void;
  logout: () => void;
}

export const DcoContext = createContext<DcoContextValue | null>(null);
export function useDco(): DcoContextValue {
  const value = useContext(DcoContext);
  if (!value) throw new Error('useDco must be used inside the DCO dashboard');
  return value;
}

const ALL: Scope[] = ['user', 'assignments', 'notifications', 'metrics'];

export function useDcoStore(uid: string | null): DcoStore {
  const [data, setData] = useState<DcoData>({ user: null, assignments: [], notifications: [], metrics: {} });
  const [status, setStatus] = useState<DcoStore['status']>('loading');
  const [failed, setFailed] = useState<Scope[]>([]);
  const controller = useRef<AbortController | null>(null);

  const reload = useCallback(async (scopes: Scope[] = ALL) => {
    if (!uid) return;
    const signal = controller.current?.signal;
    const loaders: Record<Scope, () => Promise<Partial<DcoData>>> = {
      user: async () => ({ user: await profileApi.user(signal) }),
      assignments: async () => ({ assignments: ((await trackerApi.assignments(signal)).assignments || []).map(normalizeAssignment).filter((a) => a.id) }),
      notifications: async () => ({ notifications: (await notificationApi.list(signal)).notifications || [] }),
      metrics: async () => ({ metrics: await profileApi.metrics(signal) }),
    };
    const results = await Promise.allSettled(scopes.map((scope) => loaders[scope]()));
    if (signal?.aborted) return;
    const patch: Partial<DcoData> = {};
    const broken: Scope[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') Object.assign(patch, result.value);
      else if (!isAbortError(result.reason)) broken.push(scopes[index]);
    });
    setData((current) => ({ ...current, ...patch }));
    setFailed((current) => [...current.filter((scope) => !scopes.includes(scope)), ...broken]);
    // Without the officer's own record nothing else can be trusted.
    setStatus((current) => (scopes.includes('user') && broken.includes('user') && current === 'loading' ? 'error' : 'ready'));
  }, [uid]);

  useEffect(() => {
    if (!uid) return undefined;
    controller.current = new AbortController();
    void reload();
    const timer = window.setInterval(() => { if (!document.hidden) void reload(['assignments', 'notifications', 'metrics']); }, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) void reload(['assignments', 'notifications']); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      controller.current?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [uid, reload]);

  // Server push (lib/live.ts): a new assignment, an approval, a rejection or a supervisor's
  // message shows up without waiting for the next refresh.
  useLiveChannel(uid || null, readSessionToken);
  useLiveRefresh((message) => {
    if (message.topics.includes('messages') || message.collections.includes('supervisor_chat_messages')) {
      window.dispatchEvent(new CustomEvent('eneji:supervisor-message'));
    }
    if (message.type === 'notification') void reload(['notifications', 'assignments']);
    else void reload(['assignments', 'notifications', 'metrics']);
  }, { enabled: !!uid, minGapMs: 1000, whileEditing: true });

  return { data, status, failed, reload };
}
