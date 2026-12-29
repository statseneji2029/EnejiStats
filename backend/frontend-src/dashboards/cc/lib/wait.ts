/** Waiting-time helpers for the queue. */
import { parse } from './format';

/** Tickets waiting longer than this are highlighted. */
export const LONG_WAIT_MINUTES = 30;

export const waitedMinutes = (since: string | null | undefined, now = Date.now()): number | null => {
  const date = parse(since);
  return date ? Math.max(0, Math.floor((now - date.getTime()) / 60000)) : null;
};

export const waitText = (minutes: number | null): string => {
  if (minutes === null) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
};
