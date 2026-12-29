/**
 * Live updates for this dashboard.
 *
 * One WebSocket (/ws/member/{channel}) is shared by everything on the page. The server
 * watches the database and says what changed:
 *
 *     {type: "notification", ...}                         a new alert for this account
 *     {type: "sync", topics: [...], collections: [...]}   something this account can see changed
 *
 * A message never carries data: whoever listens reloads through the normal API. While the
 * socket is down the dashboard's ordinary timed refresh keeps working, and everything is
 * reloaded once when the connection comes back.
 */
import { useEffect, useRef } from 'preact/hooks';

export interface LiveMessage {
  type: 'notification' | 'sync' | 'resync';
  topics: string[];
  collections: string[];
}
type Listener = (message: LiveMessage) => void;
type TokenReader = () => string | null | undefined;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let channel = '';
let readToken: TokenReader = () => null;
let users = 0;
let retryTimer = 0;
let beatTimer = 0;
let wait = 2000;
let openedOnce = false;
let live = false;

function emit(message: LiveMessage): void {
  listeners.forEach((listener) => { try { listener(message); } catch { /* one listener must not stop the others */ } });
}

function connect(): void {
  if (!channel || users <= 0) return;
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  // The sign-in cookie travels with the handshake; a stored token is added when there is one.
  const token = readToken();
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  let current: WebSocket;
  try {
    current = new WebSocket(`${scheme}://${window.location.host}/ws/member/${encodeURIComponent(channel)}${query}`);
  } catch {
    retryTimer = window.setTimeout(connect, wait);
    wait = Math.min(wait * 2, 30000);
    return;
  }
  socket = current;
  current.onopen = () => {
    live = true;
    wait = 2000;
    window.clearInterval(beatTimer);
    beatTimer = window.setInterval(() => { if (current.readyState === WebSocket.OPEN) current.send('ping'); }, 20000);
    if (openedOnce) emit({ type: 'resync', topics: [], collections: [] });   // catch up on what was missed
    openedOnce = true;
  };
  current.onmessage = (event) => {
    if (event.data === 'pong') return;
    try {
      const message = JSON.parse(String(event.data));
      if (message.type === 'ping') { current.send('ping'); return; }
      if (message.type === 'notification') emit({ type: 'notification', topics: ['notification'], collections: ['notifications'] });
      else if (message.type === 'sync') {
        emit({
          type: 'sync',
          topics: Array.isArray(message.topics) ? message.topics.map(String) : [],
          collections: Array.isArray(message.collections) ? message.collections.map(String) : [],
        });
      }
    } catch { /* not a JSON frame */ }
  };
  current.onclose = () => {
    if (socket === current) socket = null;
    live = false;
    window.clearInterval(beatTimer);
    if (users <= 0) return;
    retryTimer = window.setTimeout(connect, wait);
    wait = Math.min(wait * 2, 30000);
  };
  current.onerror = () => { try { current.close(); } catch { /* already closed */ } };
}

/** Opens the shared connection (once, however many callers ask). Returns the function that releases it. */
export function startLive(id: string, token?: TokenReader): () => void {
  if (!id) return () => undefined;
  if (token) readToken = token;
  users += 1;
  if (channel !== id || !socket) {
    if (socket && channel !== id) { try { socket.close(); } catch { /* already closed */ } socket = null; }
    channel = id;
    window.clearTimeout(retryTimer);
    if (!socket) connect();
  }
  return () => {
    users = Math.max(0, users - 1);
    if (users > 0) return;
    window.clearTimeout(retryTimer);
    window.clearInterval(beatTimer);
    const current = socket;
    socket = null;
    live = false;
    openedOnce = false;
    if (current) { try { current.close(); } catch { /* already closed */ } }
  };
}

/** Hears every live message. Returns the function that stops listening. */
export function onLive(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** True while the socket is open. */
export const isLive = (): boolean => live;

/** Keeps the shared connection open for as long as the calling component is mounted. */
export function useLiveChannel(id: string | null | undefined, token?: TokenReader): void {
  useEffect(() => (id ? startLive(id, token) : undefined), [id]); // eslint-disable-line react-hooks/exhaustive-deps
}

export interface LiveRefreshOptions {
  /** Off while the data it refreshes is not on screen. */
  enabled?: boolean;
  /** Shortest time between two reloads; changes arriving sooner are merged into one. */
  minGapMs?: number;
  /** Reload only for these changes (collection or topic names). Everything when omitted. */
  only?: string[];
  /** Reload even while the person is typing (chats, alerts). Otherwise it waits until they stop. */
  whileEditing?: boolean;
}

/** True while the person is typing in a field: a reload now could replace what they are entering. */
export function isEditing(): boolean {
  const element = document.activeElement as HTMLElement | null;
  if (!element) return false;
  if (element.isContentEditable || element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return true;
  if (element.tagName !== 'INPUT') return false;
  return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes((element as HTMLInputElement).type);
}

/** Same content? Lets a reload that found nothing new leave the screen (and any open form) untouched. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
}

/**
 * Calls `refresh` when the server reports a change — at most once per `minGapMs`, and not
 * while the tab is hidden (it runs once when the tab is shown again).
 */
export function useLiveRefresh(refresh: (message: LiveMessage) => void, options: LiveRefreshOptions = {}): void {
  const { enabled = true, minGapMs = 1500, only, whileEditing = false } = options;
  const latest = useRef(refresh);
  latest.current = refresh;
  const filter = only ? only.join('|') : '';
  useEffect(() => {
    if (!enabled) return undefined;
    let last = 0;
    let timer = 0;
    let waiting: LiveMessage | null = null;
    const wanted = filter ? new Set(filter.split('|')) : null;
    const run = () => {
      timer = 0;
      if (!waiting) return;
      if (document.visibilityState !== 'visible') return;      // kept for when the tab is shown again
      if (!whileEditing && isEditing()) { timer = window.setTimeout(run, 1500); return; }
      const message = waiting;
      waiting = null;
      last = Date.now();
      latest.current(message);
    };
    const off = onLive((message) => {
      if (wanted && message.type === 'sync' && ![...message.collections, ...message.topics].some((name) => wanted.has(name))) return;
      waiting = waiting
        ? { type: message.type === 'resync' || waiting.type === 'resync' ? 'resync' : 'sync',
            topics: [...new Set([...waiting.topics, ...message.topics])],
            collections: [...new Set([...waiting.collections, ...message.collections])] }
        : message;
      if (timer) return;
      timer = window.setTimeout(run, Math.max(0, last + minGapMs - Date.now()));
    });
    const onVisible = () => { if (document.visibilityState === 'visible' && waiting && !timer) timer = window.setTimeout(run, 0); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { off(); window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [enabled, minGapMs, filter, whileEditing]);
}
