/**
 * Supervisor store: identity, notifications and the live connection.
 *
 * The server pushes `{type:"sync", topics:[...]}` on /ws/member/{id} whenever the
 * database changes. Each topic has a version counter; a tab reloads when the
 * versions it depends on move. While the socket is down the dashboard polls, and
 * says so in the header instead of pretending to be live.
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError, notificationApi, readSessionToken } from '../api';
import { isEditing } from '../lib/live';
import type { Dict, Notice, TabId, Topic } from '../types';
import type { ToastType } from '../types';

export type Versions = Record<Topic, number>;
const TOPICS: Topic[] = ['notification', 'monitoring', 'assignments', 'matches', 'reviews', 'earnings', 'messages', 'team'];
const zero = (): Versions => Object.fromEntries(TOPICS.map((t) => [t, 0])) as Versions;
const POLL_LIVE_MS = 60000;
const POLL_OFFLINE_MS = 15000;

export interface Connection { state: 'connecting' | 'live' | 'polling'; lastSync: number | null; }

export interface SupervisorContextValue {
  uid: string;
  user: Dict;
  reloadUser: () => Promise<void>;
  versions: Versions;
  connection: Connection;
  refresh: (topics?: Topic[]) => void;
  notices: Notice[];
  noticesError: string;
  setNotices: (next: (current: Notice[]) => Notice[]) => void;
  toast: (message: string, type?: ToastType, duration?: number) => void;
  goTab: (tab: TabId, view?: string) => void;
  /** A tab may be asked to open something: a sub-view name or a match id. */
  requested: { tab: TabId; view: string; nonce: number } | null;
  logout: () => void;
}

export const SupervisorContext = createContext<SupervisorContextValue | null>(null);
export function useSupervisor(): SupervisorContextValue {
  const value = useContext(SupervisorContext);
  if (!value) throw new Error('SupervisorContext is missing');
  return value;
}

export function useLiveConnection(uid: string | null) {
  const [versions, setVersions] = useState<Versions>(zero);
  const [connection, setConnection] = useState<Connection>({ state: 'connecting', lastSync: null });
  const live = useRef(false);

  const refresh = useCallback((topics: Topic[] = TOPICS) => {
    setVersions((current) => {
      const next = { ...current };
      topics.forEach((topic) => { if (topic in next) next[topic] += 1; });
      return next;
    });
  }, []);

  useEffect(() => {
    if (!uid) return undefined;
    let closed = false;
    let socket: WebSocket | null = null;
    let retry = 0;
    let wait = 2000;
    let opened = false;
    let lastPoll = Date.now();
    let lastBroad = 0;

    const connect = () => {
      const token = readSessionToken();
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      // The auth cookie travels with the handshake; a stored token is added when there is one.
      socket = new WebSocket(`${scheme}://${window.location.host}/ws/member/${encodeURIComponent(uid)}${token ? `?token=${encodeURIComponent(token)}` : ''}`);
      socket.onopen = () => {
        live.current = true;
        wait = 2000;
        setConnection({ state: 'live', lastSync: Date.now() });
        if (opened) refresh();       // catch up on whatever changed while disconnected
        opened = true;
      };
      socket.onmessage = (event) => {
        if (event.data === 'pong') return;
        try {
          const message = JSON.parse(String(event.data));
          if (message.type === 'ping') { socket?.send('ping'); return; }
          if (message.type === 'sync' && Array.isArray(message.topics)) {
            const known = (message.topics as Topic[]).filter((topic) => TOPICS.includes(topic));
            if (known.length) refresh(known);
            else if (Date.now() - lastBroad > 5000 && !isEditing()) { lastBroad = Date.now(); refresh(); }   // wallet, account, payouts ...
            else return;
          }
          else if (message.type === 'notification') refresh(['notification']);
          else return;
          setConnection({ state: 'live', lastSync: Date.now() });
        } catch { /* not a JSON frame */ }
      };
      socket.onclose = () => {
        live.current = false;
        if (closed) return;
        setConnection((current) => ({ state: 'polling', lastSync: current.lastSync }));
        retry = window.setTimeout(connect, wait);
        wait = Math.min(wait * 2, 30000);
      };
    };
    connect();

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastPoll < (live.current ? POLL_LIVE_MS : POLL_OFFLINE_MS)) return;
      lastPoll = Date.now();
      refresh();
    }, 5000);
    const onVisible = () => { if (document.visibilityState === 'visible') { lastPoll = Date.now(); refresh(); } };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      closed = true;
      window.clearTimeout(retry);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      socket?.close();
    };
  }, [uid, refresh]);

  return { versions, connection, refresh };
}

export function useNotices(uid: string | null, version: number) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [noticesError, setError] = useState('');
  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    notificationApi.list(uid, controller.signal)
      .then((rows) => { setNotices(rows); setError(''); })
      .catch((error) => { if (!isAbortError(error)) setError('Notifications could not be refreshed.'); });
    return () => controller.abort();
  }, [uid, version]);
  return { notices, noticesError, setNotices };
}

/** A clock that ticks every `ms`, for live match time and "x seconds ago". */
export function useNow(ms = 1000, enabled = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(timer);
  }, [ms, enabled]);
  return now;
}
