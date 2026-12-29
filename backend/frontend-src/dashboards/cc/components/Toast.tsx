/** Toast notifications — a polite live region shared by every tab. */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ToastFn, ToastType } from '../types';

interface ToastItem { id: number; msg: string; type: ToastType; }

const ICONS: Record<ToastType, string> = {
  success: 'fa-check-circle',
  error: 'fa-times-circle',
  warning: 'fa-exclamation-triangle',
  info: 'fa-info-circle',
};

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef<number[]>([]);
  const removeToast = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const addToast = useCallback<ToastFn>((msg, type = 'info', dur = 4000) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.slice(-4), { id, msg: String(msg), type }]);
    timers.current.push(window.setTimeout(() => removeToast(id), dur));
  }, [removeToast]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  return { toasts, addToast, removeToast };
}

export function ToastContainer({ toasts, removeToast }: { toasts: ToastItem[]; removeToast: (id: number) => void }) {
  return (
    <div class="toast-container" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => (
        <div key={t.id} class={`toast toast-${t.type}`} role={t.type === 'error' ? 'alert' : 'status'}>
          <i class={`fas ${ICONS[t.type] ?? ICONS.info}`} aria-hidden="true"></i>
          <span>{t.msg}</span>
          <button type="button" class="toast-close" aria-label="Dismiss notification" onClick={() => removeToast(t.id)}>×</button>
        </div>
      ))}
    </div>
  );
}
