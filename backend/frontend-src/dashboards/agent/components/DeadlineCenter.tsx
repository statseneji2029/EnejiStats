/**
 * DeadlineCenter — keeps the things on this dashboard that run out of time in front of the user.
 *
 *  • A chip in the header shows how many time-limited items are open and counts down to the nearest one.
 *  • Clicking it lists every item, soonest first, each with its own countdown and a button that opens it.
 *  • A warning is shown ahead of time: 24 h, 6 h, 3 h, 1 h, 30 min, 15 min, 5 min and 1 min before a
 *    limit, and once more when the time is up. Each warning is given once per visit (sessionStorage).
 *
 * The items are worked out by this dashboard from records it has already loaded (lib/deadlines.ts);
 * this component only shows them and never invents one.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import Countdown, { DAY, HOUR, MINUTE, formatRemaining, urgencyOf, useCountdown } from './Countdown';

export interface Deadline {
  /** Stable for the same record and the same limit, so a warning is not repeated. */
  id: string;
  title: string;
  /** What happens when the time runs out, or what to do before then. */
  detail?: string;
  /** When the time runs out, in milliseconds. */
  at: number;
  icon?: string;
  /** Label of the button that opens the item. */
  actionLabel?: string;
  onOpen?: () => void;
}

type ToastFn = (message: string, type?: 'success' | 'error' | 'warning' | 'info', duration?: number) => void;

const THRESHOLDS = [DAY, 6 * HOUR, 3 * HOUR, HOUR, 30 * MINUTE, 15 * MINUTE, 5 * MINUTE, MINUTE];
const SEEN_KEY = 'enejistats_deadline_warnings';
const MAX_WARNINGS_AT_ONCE = 2;

const readSeen = (): Record<string, number> => {
  try { return JSON.parse(sessionStorage.getItem(SEEN_KEY) || '{}') as Record<string, number>; } catch { return {}; }
};
const writeSeen = (seen: Record<string, number>): void => {
  try { sessionStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* the warning may repeat after a reload */ }
};

export default function DeadlineCenter({ items, toast }: { items: Deadline[]; toast: ToastFn }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const sorted = useMemo(() => [...items].filter((item) => Number.isFinite(item.at)).sort((a, b) => a.at - b.at), [items]);
  const nearest = sorted.find((item) => item.at > Date.now()) ?? null;
  const left = useCountdown(nearest ? nearest.at : null);       // keeps the chip and the warnings current
  const level = nearest ? urgencyOf(left) : 'calm';

  // Warnings ahead of each limit.
  useEffect(() => {
    if (!sorted.length) return;
    const now = Date.now();
    const seen = readSeen();
    let changed = false, shown = 0;
    for (const item of sorted) {
      const remaining = item.at - now;
      const last = seen[item.id];
      if (remaining <= 0) {
        // Only announce "time is up" for something this visit was already counting down.
        if (last !== undefined && last !== 0 && remaining > -5 * MINUTE) {
          toast(`Time is up: ${item.title}.`, 'error', 12000);
          seen[item.id] = 0; changed = true;
        }
        continue;
      }
      const reached = THRESHOLDS.filter((limit) => remaining <= limit);
      if (!reached.length) continue;
      const step = Math.min(...reached);
      if (last !== undefined && last <= step) continue;
      seen[item.id] = step; changed = true;
      if (shown >= MAX_WARNINGS_AT_ONCE) continue;                 // the rest are in the list behind the chip
      shown += 1;
      toast(`${formatRemaining(remaining)} left: ${item.title}.${item.detail ? ` ${item.detail}` : ''}`,
        step <= 15 * MINUTE ? 'error' : 'warning', step <= HOUR ? 12000 : 8000);
    }
    if (changed) writeSeen(seen);
  }, [sorted, left, toast]);

  // The list closes on Escape and on a click outside it.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    const onDown = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
  }, [open]);

  if (!sorted.length) return null;
  const count = sorted.length;
  return (
    <div class="deadline-center" ref={box}>
      <button type="button" class={`deadline-chip deadline-chip--${level}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        aria-label={`${count} time-limited ${count === 1 ? 'item' : 'items'}${nearest ? `. Nearest in ${formatRemaining(left)}` : ''}`}>
        <i class="fas fa-stopwatch" aria-hidden="true"></i>
        {nearest ? <span class="deadline-chip__time">{formatRemaining(left)}</span> : null}
        <span class="deadline-chip__count" aria-hidden="true">{count > 99 ? '99+' : count}</span>
      </button>
      {open ? (
        <div class="deadline-panel" role="dialog" aria-label="Time limits">
          <div class="deadline-panel__head">
            <strong><i class="fas fa-stopwatch" aria-hidden="true"></i> Time limits</strong>
            <button type="button" class="deadline-panel__close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          </div>
          <ul class="deadline-list">
            {sorted.map((item) => (
              <li key={item.id} class="deadline-item">
                <span class="deadline-item__icon" aria-hidden="true"><i class={`fas ${item.icon || 'fa-clock'}`}></i></span>
                <div class="deadline-item__body">
                  <div class="deadline-item__title">{item.title}</div>
                  {item.detail ? <div class="deadline-item__detail">{item.detail}</div> : null}
                  <div class="deadline-item__foot">
                    <Countdown to={item.at} label="Time left" compact />
                    {item.onOpen ? <button type="button" class="deadline-item__open" onClick={() => { setOpen(false); item.onOpen?.(); }}>{item.actionLabel || 'Open'} <i class="fas fa-arrow-right" aria-hidden="true"></i></button> : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
