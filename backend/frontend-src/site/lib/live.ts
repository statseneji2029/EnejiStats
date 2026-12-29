/**
 * Live updates for the public pages.
 *
 * One read-only WebSocket (/ws/public) tells the page which public lists changed on the
 * server (players, clubs, competitions, leaderboard ...). It never carries data: the page
 * reloads the list through the ordinary public API. Without a connection the page simply
 * behaves as before (data is read when it opens).
 */
import { useEffect, useState } from 'preact/hooks';

type Listener = (names: string[]) => void;

const listeners = new Set<Listener>();
let socket: WebSocket | null = null;
let retryTimer = 0;
let beatTimer = 0;
let wait = 3000;
let openedOnce = false;

function emit(names: string[]): void {
  listeners.forEach((listener) => { try { listener(names); } catch { /* one listener must not stop the others */ } });
}

function connect(): void {
  if (socket || !listeners.size) return;
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  let current: WebSocket;
  try { current = new WebSocket(`${scheme}://${window.location.host}/ws/public`); }
  catch { retryTimer = window.setTimeout(connect, wait); wait = Math.min(wait * 2, 60000); return; }
  socket = current;
  current.onopen = () => {
    wait = 3000;
    window.clearInterval(beatTimer);
    beatTimer = window.setInterval(() => { if (current.readyState === WebSocket.OPEN) current.send('ping'); }, 20000);
    if (openedOnce) emit(['*']);          // catch up on what changed while disconnected
    openedOnce = true;
  };
  current.onmessage = (event) => {
    if (event.data === 'pong') return;
    try {
      const message = JSON.parse(String(event.data));
      if (message.type === 'ping') { current.send('ping'); return; }
      if (message.type === 'sync') {
        const names = Array.isArray(message.collections) ? message.collections : message.topics;
        if (Array.isArray(names) && names.length) emit(names.map(String));
      }
    } catch { /* not a JSON frame */ }
  };
  current.onclose = () => {
    if (socket === current) socket = null;
    window.clearInterval(beatTimer);
    if (!listeners.size) return;
    retryTimer = window.setTimeout(connect, wait);
    wait = Math.min(wait * 2, 60000);
  };
  current.onerror = () => { try { current.close(); } catch { /* already closed */ } };
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    window.clearTimeout(retryTimer);
    window.clearInterval(beatTimer);
    const current = socket;
    socket = null;
    openedOnce = false;
    if (current) { try { current.close(); } catch { /* already closed */ } }
  };
}

/**
 * A number that moves when one of the named public lists changes on the server. Put it in
 * the dependency list of the effect that loads the data. It moves at most once per
 * `minGapMs`, and waits while the tab is hidden.
 */
export function useLiveVersion(only: string[], minGapMs = 4000): number {
  const [version, setVersion] = useState(0);
  const filter = only.join('|');
  useEffect(() => {
    const wanted = new Set(filter.split('|'));
    let last = 0;
    let timer = 0;
    let waiting = false;
    const run = () => {
      timer = 0;
      if (!waiting || document.visibilityState !== 'visible') return;
      waiting = false;
      last = Date.now();
      setVersion((n) => n + 1);
    };
    const off = subscribe((names) => {
      if (!names.some((name) => name === '*' || wanted.has(name))) return;
      waiting = true;
      if (!timer) timer = window.setTimeout(run, Math.max(0, last + minGapMs - Date.now()));
    });
    const onVisible = () => { if (document.visibilityState === 'visible' && waiting && !timer) timer = window.setTimeout(run, 0); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { off(); window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [filter, minGapMs]);
  return version;
}
