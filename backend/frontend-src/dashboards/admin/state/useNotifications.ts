/** Admin notifications, reloaded when the server pushes one over /ws/member/admin (lib/live.ts), and every minute. */
import { useCallback, useEffect, useState } from 'preact/hooks';
import { isAbortError, notificationsApi } from '../api';
import { useLiveChannel, useLiveRefresh } from '../lib/live';
import type { Dict } from '../types';

const CHANGED = 'eneji:admin-notifications';

export function useNotifications(enabled: boolean) {
  const [state, setState] = useState<{ items: Dict[]; unread: number; loaded: boolean; error: string }>({ items: [], unread: 0, loaded: false, error: '' });
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => window.dispatchEvent(new CustomEvent(CHANGED)), []);

  useEffect(() => {
    const onChange = () => setNonce((n) => n + 1);
    window.addEventListener(CHANGED, onChange);
    const timer = window.setInterval(() => { if (!document.hidden) onChange(); }, 60000);
    return () => { window.removeEventListener(CHANGED, onChange); window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    notificationsApi.list(controller.signal)
      .then((data) => setState({ items: data.notifications || [], unread: Number(data.unread) || 0, loaded: true, error: '' }))
      .catch((error) => { if (!isAbortError(error)) setState((s) => ({ ...s, error: 'Notifications could not be refreshed.' })); });
    return () => controller.abort();
  }, [enabled, nonce]);

  return { ...state, refresh };
}

/** One socket for the whole dashboard; it only says "something changed". Every list reloads itself (useLoad). */
export function useAdminSocket(enabled: boolean) {
  useLiveChannel(enabled ? 'admin' : null);
  useLiveRefresh((message) => {
    if (message.type !== 'sync' || message.topics.includes('notification') || message.collections.includes('notifications')) {
      window.dispatchEvent(new CustomEvent(CHANGED));
    }
  }, { enabled, minGapMs: 1000, whileEditing: true });
}
