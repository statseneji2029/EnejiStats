/**
 * Scout dashboard store: the signed-in session, the URL route and the context every tab reads.
 * Identity always comes from the server (/api/auth/me); nothing sensitive is kept in the browser.
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useState } from 'preact/hooks';
import { ApiError, authApi, isAuthError, redirectToLogin } from '../api';
import type { Dict, PaymentKind, ToastFn } from '../types';
import type { PaymentResume } from '../components/PaymentWizard';

export interface Requested { tab: string; view: string; nonce: number; }

export interface DashContextValue {
  /** The account's public id (e.g. AGT-ES-…), used in every API path. */
  uid: string;
  user: Dict;
  reloadUser: () => Promise<void>;
  toast: ToastFn;
  goTab: (tab: string, view?: string) => void;
  /** A tab may be asked to open a sub-view or a record. */
  requested: Requested | null;
  /** Bumped when something changed that other tabs should re-read. */
  version: number;
  refresh: () => void;
  unread: number;
  setUnread: (count: number) => void;
  /** Open the checkout window (dashboards without payments leave this as a no-op). */
  /** Opens the payment wizard; `resume` continues a payment started earlier. */
  openWizard: (kind: PaymentKind, resume?: PaymentResume) => void;
  logout: () => void;
}

export const DashContext = createContext<DashContextValue | null>(null);
export function useDash(): DashContextValue {
  const value = useContext(DashContext);
  if (!value) throw new Error('DashContext is missing');
  return value;
}

export interface Session { state: 'checking' | 'ready' | 'error'; uid: string; user: Dict; message?: string; }

/** Restore the session and make sure the account has one of the roles this dashboard serves. */
export function useSession(roles: string[], idFields: string[]) {
  const [session, setSession] = useState<Session>({ state: 'checking', uid: '', user: {} });
  const [attempt, setAttempt] = useState(0);
  const roleKey = roles.join(',');
  const idKey = idFields.join(',');

  const read = useCallback(async (signal?: AbortSignal) => {
    const user = await authApi.me(signal);
    const role = String(user.role || user.user_type || '').toLowerCase();
    if (!roleKey.split(',').includes(role)) { redirectToLogin(); throw new ApiError('This account cannot open this dashboard.', 403); }
    const uid = [...idKey.split(','), 'user_id', 'unique_id'].map((field) => user[field]).find((value) => value) as string | undefined;
    if (!uid) throw new ApiError('Your account has no identifier yet. Please contact support.', 500);
    return { uid: String(uid), user };
  }, [roleKey, idKey]);

  useEffect(() => {
    const controller = new AbortController();
    setSession({ state: 'checking', uid: '', user: {} });
    read(controller.signal)
      .then(({ uid, user }) => setSession({ state: 'ready', uid, user }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (isAuthError(error)) { redirectToLogin(); return; }
        setSession({ state: 'error', uid: '', user: {}, message: error instanceof ApiError ? error.message : 'The EnejiStats server could not be reached.' });
      });
    return () => controller.abort();
  }, [attempt, read]);

  const reloadUser = useCallback(async () => {
    const { uid, user } = await read();
    setSession({ state: 'ready', uid, user });
  }, [read]);

  return { session, retry: () => setAttempt((n) => n + 1), reloadUser };
}

/** The active tab lives in the URL (?tab=…&view=…) so links and reloads land on the same screen. */
export function useRoute(tabIds: string[], aliases: Record<string, [string, string?]> = {}) {
  const fromUrl = useCallback((): { tab: string; view: string } => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get('tab') || window.location.hash.replace(/^#/, '');
    const alias = aliases[value];
    if (alias) return { tab: alias[0], view: params.get('view') || alias[1] || '' };
    return { tab: tabIds.includes(value) ? value : tabIds[0], view: params.get('view') || '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabIds.join(',')]);

  const [route, setRoute] = useState(fromUrl);
  const [visited, setVisited] = useState<string[]>(() => [fromUrl().tab]);
  const [requested, setRequested] = useState<Requested | null>(() => {
    const start = fromUrl();
    return start.view ? { ...start, nonce: 1 } : null;
  });

  const goTab = useCallback((tab: string, view = '') => {
    setRoute({ tab, view });
    setVisited((seen) => (seen.includes(tab) ? seen : [...seen, tab]));
    setRequested((current) => (view ? { tab, view, nonce: (current?.nonce ?? 0) + 1 } : current));
    const url = new URL(window.location.href);
    if (tab === tabIds[0]) url.searchParams.delete('tab'); else url.searchParams.set('tab', tab);
    url.searchParams.delete('view');
    url.hash = '';
    window.history.replaceState(null, '', url);
    window.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabIds.join(',')]);

  return { route, visited, requested, goTab };
}

/** Re-run `tick` every `ms` while the page is visible, and once when it becomes visible again. */
export function usePolling(tick: () => void, ms: number, enabled = true): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') tick(); }, ms);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, enabled]);
}
