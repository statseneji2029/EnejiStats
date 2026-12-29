/**
 * Shared state for the Admin Dashboard: the signed-in administrator, the
 * toast, navigation between tabs and the "work waiting" counters shown in
 * the menu. Each tab loads its own records with useLoad.
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { financeApi, isAbortError, messageOf, messagesApi, usersApi } from '../api';
import { listOf, toNumber } from '../lib/format';
import { sameData, useLiveRefresh } from '../lib/live';
import type { AdminUser, TabId, ToastFn, WorkQueue } from '../types';

export interface AdminContextValue {
  admin: AdminUser;
  toast: ToastFn;
  /** Open a tab, optionally on one of its views (e.g. goTab('finance', 'payouts')). */
  goTab: (tab: TabId, view?: string) => void;
  /** The view requested for a tab by the last goTab call or by the page address. */
  requestedView: { tab: TabId; view: string; nonce: number } | null;
  queue: WorkQueue;
  refreshQueue: () => void;
}

export const AdminContext = createContext<AdminContextValue | null>(null);
export const useAdmin = (): AdminContextValue => {
  const value = useContext(AdminContext);
  if (!value) throw new Error('AdminContext is not available');
  return value;
};

export interface LoadState<T> { data: T | null; loading: boolean; error: string; reload: () => void; }

/**
 * Load live data. A newer request cancels the one before it, so a slow answer
 * can never overwrite a newer one. `enabled` lets a hidden tab wait.
 */
export function useLoad<T>(loader: (signal: AbortSignal) => Promise<T>, deps: unknown[], enabled = true): LoadState<T> {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string }>({ data: null, loading: enabled, error: '' });
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  /** Set by a live update: reload behind what is on screen, without a spinner. */
  const quiet = useRef(false);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const background = quiet.current;
    quiet.current = false;
    if (!background) setState((current) => ({ ...current, loading: true, error: '' }));
    loaderRef.current(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        // Nothing new: keep the same object, so forms filled from it are not reset.
        setState((current) => (background && sameData(current.data, data)
          ? (current.loading || current.error ? { ...current, loading: false, error: '' } : current)
          : { data, loading: false, error: '' }));
      })
      .catch((error) => {
        if (controller.signal.aborted || isAbortError(error) && controller.signal.aborted) return;
        // A background reload that fails leaves the screen as it was.
        if (background) setState((current) => (current.loading ? { ...current, loading: false, error: current.data ? '' : messageOf(error, 'The server could not be reached.') } : current));
        else setState((current) => ({ ...current, loading: false, error: messageOf(error, 'The server could not be reached.') }));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce, enabled]);
  const reload = useCallback(() => setNonce((value) => value + 1), []);
  // The server says something changed: reload quietly (waits while the administrator is typing).
  useLiveRefresh(() => { quiet.current = true; setNonce((value) => value + 1); }, { enabled, minGapMs: 4000 });
  return { ...state, reload };
}

/** Debounce a fast-changing value such as a search box. */
export function useDebounced<T>(value: T, delayMs = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** Runs one action at a time and reports its result through the toast. Returns true on success. */
export function useAction(toast: ToastFn) {
  const [busy, setBusy] = useState('');
  const running = useRef(false);
  const run = useCallback(async (key: string, action: () => Promise<unknown>, success?: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(key);
    try {
      await action();
      if (success) toast(success, 'success');
      return true;
    } catch (error) {
      toast(messageOf(error), 'error', 7000);
      return false;
    } finally {
      running.current = false;
      setBusy('');
    }
  }, [toast]);
  return { busy, run };
}

const EMPTY_QUEUE: WorkQueue = { payments: 0, approvals: 0, payouts: 0, tickets: 0, background: 0, deletions: 0 };
const QUEUE_REFRESH_MS = 60000;

/** Counts of work waiting for an administrator; refreshed every minute while the page is visible. */
export function useWorkQueue(enabled: boolean): { queue: WorkQueue; refreshQueue: () => void } {
  const [queue, setQueue] = useState<WorkQueue>(EMPTY_QUEUE);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const load = async () => {
      const s = controller.signal;
      const results = await Promise.allSettled([
        financeApi.payments({ status: 'pending_review,receipt_uploaded', page: 1, limit: 1 }, s),
        usersApi.pendingScouts(s), usersApi.pendingPlayers(s),
        financeApi.payouts({ status: 'pending', page: 1, limit: 1 }, s),
        messagesApi.tickets({ status: 'open', page: 1, limit: 1 }, s),
        usersApi.backgroundChecks({ status: 'pending', page: 1, limit: 1 }, s),
        usersApi.deletionRequests({ status: 'pending', page: 1, limit: 1 }, s),
      ]);
      if (s.aborted) return;
      const value = (index: number): any => (results[index].status === 'fulfilled' ? (results[index] as PromiseFulfilledResult<any>).value : null);
      setQueue((current) => ({
        payments: value(0) ? toNumber(value(0).total) : current.payments,
        approvals: value(1) || value(2) ? listOf(value(1), ['scouts']).length + listOf(value(2), ['players']).length : current.approvals,
        payouts: value(3) ? toNumber(value(3).total) : current.payouts,
        tickets: value(4) ? toNumber(value(4).stats?.open ?? value(4).total) : current.tickets,
        background: value(5) ? toNumber(value(5).total) : current.background,
        deletions: value(6) ? toNumber(value(6).total) : current.deletions,
      }));
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, QUEUE_REFRESH_MS);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [enabled, nonce]);
  const refreshQueue = useCallback(() => setNonce((value) => value + 1), []);
  // New work (a receipt, an approval, a ticket) moves the counters at once.
  useLiveRefresh(refreshQueue, { enabled, minGapMs: 5000, whileEditing: true });
  return { queue, refreshQueue };
}
