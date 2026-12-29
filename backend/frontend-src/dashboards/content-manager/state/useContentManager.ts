/**
 * useContentManager — the dashboard's live data store.
 *
 * Loads every section from FastAPI in parallel, keeps the sections that
 * could not be loaded in `failed` (the screen says so; nothing is invented),
 * and refreshes quietly every 30 seconds while the page is visible.
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { cmApi, isAuthError, redirectToLogin } from '../api';
import { useLiveRefresh } from '../lib/live';
import type { DashboardData, DataScope, Dict, MatchCentreView, RequestIntent, TabId, ToastFn } from '../types';

const EMPTY: DashboardData = { manager: null, players: [], requests: [], contracts: [], notifications: [], linkedMatches: [], clubs: [] };

export const SCOPE_LABELS: Record<DataScope, string> = {
  manager: 'your account', players: 'managed players', requests: 'stats requests', contracts: 'agreements',
  notifications: 'notifications', linkedMatches: 'linked matches', clubs: 'clubs',
};
const ALL_SCOPES = Object.keys(SCOPE_LABELS) as DataScope[];
const POLL_MS = 30000;
/** Linked matches and clubs are read through every managed player, so they refresh less often. */
const SLOW_SCOPES: DataScope[] = ['linkedMatches', 'clubs', 'contracts'];
const SLOW_EVERY = 4;

const LOADERS: Record<DataScope, (signal: AbortSignal) => Promise<Partial<DashboardData>>> = {
  manager: (signal) => cmApi.me(signal).then((r) => ({ manager: r.manager ?? null })),
  players: (signal) => cmApi.players(signal).then((r) => ({ players: Array.isArray(r.players) ? r.players : [] })),
  requests: (signal) => cmApi.statsRequests(signal).then((r) => ({ requests: Array.isArray(r.requests) ? r.requests : [] })),
  contracts: (signal) => cmApi.contracts(signal).then((r) => ({ contracts: Array.isArray(r.contracts) ? r.contracts : [] })),
  notifications: (signal) => cmApi.notifications(signal).then((r) => ({ notifications: Array.isArray(r.notifications) ? r.notifications : [] })),
  linkedMatches: (signal) => cmApi.linkedMatches(signal).then((r) => ({ linkedMatches: Array.isArray(r.matches) ? r.matches : [] })),
  clubs: (signal) => cmApi.clubs(signal).then((r) => ({ clubs: Array.isArray(r.clubs) ? r.clubs : [] })),
};

export interface DashboardStore {
  data: DashboardData;
  status: 'loading' | 'ready' | 'error';
  failed: DataScope[];
  refreshing: boolean;
  reload: (scopes?: DataScope[]) => Promise<void>;
  patch: (update: (current: DashboardData) => Partial<DashboardData>) => void;
}

export function useContentManager(enabled: boolean): DashboardStore {
  const [data, setData] = useState<DashboardData>(EMPTY);
  const [status, setStatus] = useState<DashboardStore['status']>('loading');
  const [failed, setFailed] = useState<DataScope[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const load = useCallback(async (scopes: DataScope[], initial: boolean) => {
    const signal = (controller.current ??= new AbortController()).signal;
    if (!initial) setRefreshing(true);
    const results = await Promise.allSettled(scopes.map((scope) => LOADERS[scope](signal)));
    if (signal.aborted) return;
    const next: Partial<DashboardData> = {};
    const bad: DataScope[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') Object.assign(next, result.value);
      else { if (isAuthError(result.reason)) { redirectToLogin(); return; } bad.push(scopes[index]); }
    });
    setData((current) => ({ ...current, ...next }));
    setFailed((current) => [...current.filter((scope) => !scopes.includes(scope)), ...bad]);
    if (initial) setStatus(bad.includes('manager') ? 'error' : 'ready');
    setRefreshing(false);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    controller.current = new AbortController();
    setStatus('loading');
    void load(ALL_SCOPES, true);
    return () => { controller.current?.abort(); controller.current = null; };
  }, [enabled, load]);

  // Quiet refresh while the page is visible; nothing is requested from a hidden tab.
  useEffect(() => {
    if (status !== 'ready') return undefined;
    let tick = 0;
    const run = () => {
      if (document.hidden) return;
      tick += 1;
      const scopes: DataScope[] = ['players', 'requests', 'notifications'];
      if (tick % SLOW_EVERY === 0) scopes.push(...SLOW_SCOPES);
      void load(scopes, false);
    };
    const timer = window.setInterval(run, POLL_MS);
    const onVisible = () => { if (!document.hidden) void load(['requests', 'notifications', 'linkedMatches'], false); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [status, load]);

  // Server push (lib/live.ts): anything that concerns this manager is reloaded at once.
  useLiveRefresh(() => { void load(['players', 'requests', 'notifications', 'contracts', 'linkedMatches'], false); }, { enabled: status === 'ready', minGapMs: 2500, whileEditing: true });

  const reload = useCallback((scopes: DataScope[] = ALL_SCOPES) => load(scopes, false), [load]);
  const patch = useCallback<DashboardStore['patch']>((update) => setData((current) => ({ ...current, ...update(current) })), []);

  return useMemo(() => ({ data, status, failed, refreshing, reload, patch }), [data, status, failed, refreshing, reload, patch]);
}

export interface DashboardContextValue extends DashboardStore {
  toast: ToastFn;
  goTab: (tab: TabId, view?: MatchCentreView) => void;
  /** The Match Centre view another tab asked for; the nonce marks each new request. */
  requestedView: { view: MatchCentreView; nonce: number } | null;
  /** Players (and optionally a fixture) to load into the player stats request form. */
  intent: RequestIntent | null;
  requestStats: (playerIds: string[], match?: Dict | null, message?: string) => void;
  openReport: (player: Dict) => void;
  openAgreement: (player: Dict) => void;
  openLinkedMatches: () => void;
  /** The player Social Studio should open with; the nonce marks each new request. */
  socialTarget: { playerId: string; nonce: number } | null;
  openSocial: (playerId: string) => void;
  logout: () => void;
}

export const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const value = useContext(DashboardContext);
  if (!value) throw new Error('useDashboard must be used inside the content manager dashboard.');
  return value;
}
