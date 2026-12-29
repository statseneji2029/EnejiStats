/** Formatting and record helpers for the Admin Dashboard. No sample values: a missing field renders as an em dash. */
import type { Dict } from '../types';

type DateInput = string | number | Date | null | undefined;
export const DASH = '—';

const parse = (value: DateInput): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
};

/** UTC timestamps from the API are shown in the administrator's local time. */
export const fmtDate = (value: DateInput): string => {
  const date = parse(value);
  return date ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : value ? String(value) : DASH;
};
export const fmtDateTime = (value: DateInput): string => {
  const date = parse(value);
  return date ? `${fmtDate(date)}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : value ? String(value) : DASH;
};
export const timeAgo = (value: DateInput): string => {
  const date = parse(value);
  if (!date) return DASH;
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 43200) return `${Math.floor(minutes / 1440)}d ago`;
  return fmtDate(date);
};
/** Whole days until a date (negative when it has passed); null when there is no date. */
export const daysUntil = (value: DateInput): number | null => {
  const date = parse(value);
  return date ? Math.ceil((date.getTime() - Date.now()) / 86400000) : null;
};

export const toNumber = (value: unknown, fallback = 0): number => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
};
export const fmtCount = (value: unknown): string => toNumber(value).toLocaleString('en-NG');
/** Money with an explicit currency; Naira by default, as stored by the backend. */
export const formatMoney = (amount: unknown, currency = 'NGN'): string => {
  const value = toNumber(amount);
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency: currency || 'NGN', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString('en-NG')}`;
  }
};

export const human = (value: unknown): string =>
  String(value ?? '').replace(/[_-]+/g, ' ').trim().replace(/\b\w/g, (letter) => letter.toUpperCase());

/** First non-empty value among several field names. */
export const pick = (record: Dict | null | undefined, keys: string[], fallback: any = ''): any => {
  for (const key of keys) {
    const value = record?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return fallback;
};
export const text = (record: Dict | null | undefined, keys: string[], fallback = DASH): string => String(pick(record, keys, fallback));

/** Read a list from a response that may be a bare array or wrap it under one of several keys. */
export const listOf = <T = Dict>(payload: unknown, keys: string[]): T[] => {
  if (Array.isArray(payload)) return payload as T[];
  for (const key of keys) {
    const value = (payload as Dict | null)?.[key];
    if (Array.isArray(value)) return value as T[];
  }
  return [];
};

export const personName = (record: Dict | null | undefined, fallback = 'Unnamed'): string => {
  const joined = [pick(record, ['first_name', 'firstName']), pick(record, ['last_name', 'lastName'])].filter(Boolean).join(' ');
  return String(pick(record, ['full_name', 'name', 'user_name', 'club_name', 'player_name'], joined || pick(record, ['email'], fallback)));
};
export const recordId = (record: Dict | null | undefined): string =>
  String(pick(record, ['uid', 'user_id', 'unique_id', 'player_id', 'club_id', 'dco_id', 'scout_id', 'agent_id', 'supervisor_id', 'admin_id', '_id', 'id']));

export const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';

export type Tone = 'green' | 'yellow' | 'red' | 'blue' | 'gray';
/** One colour vocabulary for every status shown in the dashboard. */
export const statusTone = (status: unknown): Tone => {
  const value = String(status ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  if (/^(approved|active|completed|resolved|verified|paid|success|successful|credit|live)$/.test(value)) return 'green';
  if (/reject|suspend|cancel|fail|not_received|declin|expired|inactive|debit|closed/.test(value)) return 'red';
  if (/pending|review|trial|await|open|postponed|receipt_uploaded|processing/.test(value)) return 'yellow';
  if (/assigned|accepted|in_progress|scheduled|submitted/.test(value)) return 'blue';
  return 'gray';
};

export const copyText = async (value: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(value); return true; }
  } catch { /* fall through to the legacy path */ }
  try {
    const area = document.createElement('textarea');
    area.value = value; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
    document.body.appendChild(area); area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  } catch { return false; }
};

/** Download rows as CSV. Cells starting with = + - @ are neutralised so spreadsheets never run them as formulas. */
export const downloadCsv = (fileName: string, columns: [string, (row: Dict) => unknown][], rows: Dict[]): void => {
  const cell = (value: unknown) => {
    let out = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(out)) out = `'${out}`;
    return `"${out.replace(/"/g, '""')}"`;
  };
  const lines = [columns.map(([label]) => cell(label)).join(','), ...rows.map((row) => columns.map(([, read]) => cell(read(row))).join(','))];
  const url = URL.createObjectURL(new Blob([`\ufeff${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = fileName;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Only http(s) links from the API are ever placed in href/src. */
export const safeUrl = (value: unknown): string => {
  const url = String(value ?? '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
};
export const isImageUrl = (url: string): boolean => /\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(url) || /\/image\/upload\//.test(url);
