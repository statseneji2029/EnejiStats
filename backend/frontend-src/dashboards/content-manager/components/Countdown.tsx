/**
 * Countdown — a live "time left" chip for anything on this dashboard that has a time limit.
 *
 * It re-renders by itself: every second during the last hour, every 30 seconds before that,
 * and it catches up at once when the tab becomes visible again. The colour follows the urgency:
 * calm (more than a day), soon (within 24 hours), urgent (within the hour), critical (15 minutes),
 * over (time is up). Nothing is fetched here: the target time comes from the record being shown.
 *
 * One countdown is shown at a time for a record: the step that is current. Given a `detail`, the chip
 * becomes a button and a tap (phone) or hover (computer) shows what the time limit is for.
 */
import { useEffect, useState } from 'preact/hooks';

export type Urgency = 'calm' | 'soon' | 'urgent' | 'critical' | 'over';
export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
const DEFAULT_TZ = 'Africa/Lagos';

export const urgencyOf = (left: number): Urgency =>
  (left <= 0 ? 'over' : left <= 15 * MINUTE ? 'critical' : left <= HOUR ? 'urgent' : left <= DAY ? 'soon' : 'calm');

/** "2d 4h", "5h 07m", "12m 30s", "45s". */
export function formatRemaining(ms: number): string {
  if (!(ms > 0)) return '0s';
  const days = Math.floor(ms / DAY), hours = Math.floor((ms % DAY) / HOUR), minutes = Math.floor((ms % HOUR) / MINUTE), seconds = Math.floor((ms % MINUTE) / 1000);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  return `${seconds}s`;
}

/** Any stored time (ISO text, Date or milliseconds) as milliseconds, or null. */
export function toInstant(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const ms = value instanceof Date ? value.getTime() : new Date(String(value)).getTime();
  return Number.isFinite(ms) ? ms : null;
}

const zoneOffset = (utcMs: number, zone: string): number | null => {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(utcMs));
    const part = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return Date.UTC(+part.year, +part.month - 1, +part.day, +part.hour % 24, +part.minute, +part.second) - Math.floor(utcMs / 1000) * 1000;
  } catch { return null; }
};

/**
 * Kick-off of a match as an instant. Match times are stored as the local time of the match
 * (West Africa Time unless the record names another timezone), never the viewer's own timezone.
 */
export function kickoffInstant(date: unknown, time: unknown, timezone?: unknown): number | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? '').trim());
  const clock = /^(\d{1,2}):(\d{2})/.exec(String(time ?? '').trim());
  if (!day || !clock) return null;
  const naive = Date.UTC(+day[1], +day[2] - 1, +day[3], +clock[1], +clock[2], 0);
  const zone = String(timezone || DEFAULT_TZ).trim() || DEFAULT_TZ;
  const offset = zoneOffset(naive, zone) ?? zoneOffset(naive, DEFAULT_TZ) ?? HOUR;
  const instant = naive - (zoneOffset(naive - offset, zone) ?? offset);
  return Number.isFinite(instant) ? instant : null;
}

/** Milliseconds left until `to`, kept current. NaN when there is no target. */
export function useCountdown(to: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (to === null) return undefined;
    let timer = 0;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      const left = to - current;
      if (left < -1000) return;                                   // finished: nothing more to count
      timer = window.setTimeout(tick, left <= HOUR ? 1000 - (current % 1000) + 5 : Math.min(30_000, left - HOUR + 1000));
    };
    tick();
    const onVisible = () => { if (!document.hidden) { window.clearTimeout(timer); tick(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [to]);
  return to === null ? NaN : to - now;
}

export interface CountdownProps {
  /** When the time runs out: ISO text, Date or milliseconds. Renders nothing when it is missing. */
  to: unknown;
  /** Words before the time, e.g. "Closes in". */
  label?: string;
  /** Shown once the time has run out. */
  doneLabel?: string;
  compact?: boolean;
  /** What the time limit is for. With `detail`, tapping or hovering the countdown shows both. */
  title?: string;
  /** What has to be done before the time runs out, or what happens when it does. */
  detail?: string;
}

let tipSerial = 0;

export default function Countdown({ to, label = 'Time left', doneLabel = 'Time is up', compact, title, detail }: CountdownProps) {
  const target = toInstant(to);
  const left = useCountdown(target);
  const [open, setOpen] = useState(false);
  const [tipId] = useState(() => { tipSerial += 1; return `countdown-tip-${tipSerial}`; });
  if (target === null) return null;
  const level = urgencyOf(left);
  const until = `Until ${new Date(target).toLocaleString()}`;
  const face = (
    <>
      <i class={`fas ${level === 'over' ? 'fa-hourglass-end' : 'fa-hourglass-half'}`} aria-hidden="true"></i>
      {level === 'over'
        ? <span class="countdown__label">{doneLabel}</span>
        : <><span class="countdown__label">{label}</span> <strong class="countdown__time">{formatRemaining(left)}</strong></>}
    </>
  );
  const classes = `countdown countdown--${level}${compact ? ' countdown--compact' : ''}`;
  if (!detail) return <span class={classes} role="timer" title={until}>{face}</span>;
  // With an explanation the countdown is a button: hover shows it on a computer, a tap shows it on a phone.
  return (
    <span class={`countdown-tip${open ? ' is-open' : ''}`} onMouseLeave={() => setOpen(false)}>
      <button type="button" class={`${classes} countdown--info`} aria-expanded={open} aria-describedby={tipId}
        onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }} onBlur={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
        <span class="countdown__face">{face}</span>
        <i class="fas fa-circle-info countdown__more" aria-hidden="true"></i>
      </button>
      <span class="countdown-tip__panel" role="tooltip" id={tipId}>
        {title ? <strong class="countdown-tip__title">{title}</strong> : null}
        <span class="countdown-tip__detail">{detail}</span>
        <span class="countdown-tip__when">{until}</span>
      </span>
    </span>
  );
}
