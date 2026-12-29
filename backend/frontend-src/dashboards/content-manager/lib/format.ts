/** Content Manager Dashboard — formatting and small display helpers. */
import type { Dict } from '../types';

type DateInput = string | number | Date | null | undefined;

const toDate = (value: DateInput): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  // A plain calendar date must not shift a day in timezones behind UTC.
  const text = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value;
  const date = text instanceof Date ? text : new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const fmtDate = (value: DateInput): string => {
  const date = toDate(value);
  return date ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
};

export const fmtDateTime = (value: DateInput): string => {
  const date = toDate(value);
  return date ? date.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
};

export const timeAgo = (value: DateInput): string => {
  const date = toDate(value);
  if (!date) return '';
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return fmtDate(date);
};

export const daysUntil = (value: DateInput): number | null => {
  const date = toDate(value);
  return date ? Math.ceil((date.getTime() - Date.now()) / 86400000) : null;
};

export const todayIso = (): string => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};

export const plural = (count: number, word: string): string => `${count} ${word}${Number(count) === 1 ? '' : 's'}`;
export const tokens = (count: number | string | null | undefined): string => plural(Number(count) || 0, 'token');
export const lc = (value: unknown): string => String(value ?? '').trim().toLowerCase();
export const titleCase = (value: unknown): string => String(value ?? '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export const initials = (name: unknown): string =>
  String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';

export const refOf = (row: Dict | null | undefined): string => String(row?.reference_id || row?.request_id || row?._id || row?.id || '');

/** pending | assigned | in progress | completed | cancelled | rejected … in one spelling. */
export const statusKey = (status: unknown): string => {
  const value = lc(status || 'pending').replace(/[_-]+/g, ' ');
  if (value === 'declined') return 'rejected';
  if (value === 'canceled') return 'cancelled';
  return value;
};

export const statusTone = (status: unknown): 'green' | 'red' | 'blue' | 'yellow' | 'gray' => {
  const value = statusKey(status);
  if (['completed', 'verified', 'approved', 'active', 'accepted'].includes(value)) return 'green';
  if (['rejected', 'cancelled', 'terminated', 'declined', 'expired'].includes(value)) return 'red';
  if (['assigned', 'in progress'].includes(value)) return 'blue';
  if (['withdrawn'].includes(value)) return 'gray';
  return 'yellow';
};

export const isOpenRequest = (row: Dict): boolean => ['pending', 'submitted', 'under review', 'assigned', 'in progress'].includes(statusKey(row.status));
export const isClosedWell = (row: Dict): boolean => ['completed', 'verified', 'approved'].includes(statusKey(row.status));

/** First defined, non-empty value. */
export const first = (...values: unknown[]): any => values.find((v) => v !== undefined && v !== null && String(v) !== '') ?? '';

export const copyText = async (text: string): Promise<boolean> => {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
};
