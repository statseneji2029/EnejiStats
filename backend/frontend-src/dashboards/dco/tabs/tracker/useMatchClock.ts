/**
 * Match clock for the tracker.
 *
 * Time is derived from wall-clock timestamps, not from counting ticks, so the clock stays
 * right when the phone sleeps or the tab is throttled, and it survives a reload.
 */
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';

export type Phase = 'pre' | 'first_half' | 'half_time' | 'second_half' | 'full_time';
export interface ClockSnapshot { phase: Phase; base: number; startedAt: number | null; firstHalfSeconds: number; }
export const INITIAL_CLOCK: ClockSnapshot = { phase: 'pre', base: 0, startedAt: null, firstHalfSeconds: 0 };
const HALF = 45 * 60;

export const periodOf = (phase: Phase): 1 | 2 => (phase === 'second_half' || phase === 'full_time' ? 2 : 1);
export const secondsOf = (clock: ClockSnapshot, now = Date.now()): number => Math.max(0, Math.floor(clock.base + (clock.startedAt ? (now - clock.startedAt) / 1000 : 0)));
/** Seconds since kickoff on the 90-minute scale the server uses (second half starts at 45:00). */
export const matchSeconds = (period: 1 | 2, seconds: number): number => (period === 2 ? HALF : 0) + Math.max(0, Math.floor(seconds));
/** "37'" · "45+2'" · "63'" · "90+4'" */
export const minuteLabel = (period: 1 | 2, seconds: number): string => {
  const minute = Math.floor(seconds / 60) + 1;
  if (minute > 45) return `${period === 1 ? 45 : 90}+${minute - 45}'`;
  return `${(period === 2 ? 45 : 0) + minute}'`;
};

export interface MatchClock {
  snapshot: ClockSnapshot; phase: Phase; period: 1 | 2; seconds: number; running: boolean; started: boolean;
  /** True while play can be recorded (either half, even when briefly paused). */
  inPlay: boolean;
  kickOff: () => void; pause: () => void; resume: () => void; endFirstHalf: () => void; startSecondHalf: () => void; fullTime: () => void; reopen: () => void; reset: () => void;
  restore: (snapshot: ClockSnapshot) => void;
}

export function useMatchClock(initial: ClockSnapshot = INITIAL_CLOCK): MatchClock {
  const [snapshot, setSnapshot] = useState<ClockSnapshot>(initial);
  const [, setTick] = useState(0);
  const running = snapshot.startedAt !== null;

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setTick((n) => n + 1), 500);
    const onVisible = () => setTick((n) => n + 1);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [running]);

  const stop = (clock: ClockSnapshot): ClockSnapshot => ({ ...clock, base: secondsOf(clock), startedAt: null });
  const kickOff = useCallback(() => setSnapshot((c) => (c.phase === 'pre' ? { ...c, phase: 'first_half', base: 0, startedAt: Date.now() } : c)), []);
  const pause = useCallback(() => setSnapshot((c) => (c.startedAt ? stop(c) : c)), []);
  const resume = useCallback(() => setSnapshot((c) => ((c.phase === 'first_half' || c.phase === 'second_half') && !c.startedAt ? { ...c, startedAt: Date.now() } : c)), []);
  const endFirstHalf = useCallback(() => setSnapshot((c) => (c.phase === 'first_half' ? { ...stop(c), phase: 'half_time', firstHalfSeconds: secondsOf(c) } : c)), []);
  const startSecondHalf = useCallback(() => setSnapshot((c) => (c.phase === 'half_time' ? { ...c, phase: 'second_half', base: 0, startedAt: Date.now() } : c)), []);
  const fullTime = useCallback(() => setSnapshot((c) => (c.phase === 'second_half' ? { ...stop(c), phase: 'full_time' } : c)), []);
  /** Full time was pressed by mistake: back to the second half, paused, nothing lost. */
  const reopen = useCallback(() => setSnapshot((c) => (c.phase === 'full_time' ? { ...c, phase: 'second_half' } : c)), []);
  const reset = useCallback(() => setSnapshot(INITIAL_CLOCK), []);

  const seconds = secondsOf(snapshot);
  return useMemo(() => ({
    snapshot, phase: snapshot.phase, period: periodOf(snapshot.phase), seconds, running, started: snapshot.phase !== 'pre',
    inPlay: snapshot.phase === 'first_half' || snapshot.phase === 'second_half',
    kickOff, pause, resume, endFirstHalf, startSecondHalf, fullTime, reopen, reset, restore: setSnapshot,
  }), [snapshot, seconds, running, kickOff, pause, resume, endFirstHalf, startSecondHalf, fullTime, reopen, reset]);
}
