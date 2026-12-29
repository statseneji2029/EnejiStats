/** Formatting helpers for the Communications dashboard. Timestamps arrive in UTC and are shown in local time. */
export const text = (value: unknown): string => {
  const s = value === null || value === undefined ? '' : String(value).trim();
  return s && s !== 'undefined' && s !== 'null' ? s : '';
};
export const titleCase = (value: unknown): string => text(value).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase());
export const first = (...values: unknown[]): string => { for (const v of values) { const s = text(v); if (s) return s; } return ''; };

export const parse = (value: unknown): Date | null => {
  const raw = text(value);
  if (!raw) return null;
  // A bare ISO timestamp from the API is UTC.
  const iso = /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(raw) ? `${raw}Z` : raw;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : iso);
  return Number.isFinite(date.getTime()) ? date : null;
};
export const formatDate = (value: unknown): string => parse(value)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) ?? text(value);
export const formatDateTime = (value: unknown): string => parse(value)?.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) ?? text(value);
export const formatTime = (value: unknown): string => {
  const match = /^(\d{1,2}):(\d{2})/.exec(text(value));
  if (!match) return text(value);
  const hours = Number(match[1]);
  return `${hours % 12 || 12}:${match[2]} ${hours >= 12 ? 'PM' : 'AM'}`;
};
export const timeAgo = (value: unknown, now = Date.now()): string => {
  const date = parse(value);
  if (!date) return '';
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return formatDate(value);
};
export const naira = (value: unknown): string => {
  const amount = Number(value);
  return `₦${(Number.isFinite(amount) ? amount : 0).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
export const distance = (metres: number | null): string => (metres === null ? '' : metres < 1000 ? `${metres} m` : `${(metres / 1000).toFixed(1)} km`);
export const initials = (name: string): string => text(name).split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
export const errorText = (error: unknown, fallback = 'Something went wrong. Please try again.'): string => (error instanceof Error && error.message ? error.message : fallback);
export const fixtureName = (row: { home_team?: string; away_team?: string }): string =>
  row.home_team || row.away_team ? `${row.home_team || 'Home team'} v ${row.away_team || 'Away team'}` : 'Fixture not named';
export const place = (...parts: (string | undefined)[]): string => parts.map(text).filter(Boolean).join(', ');
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;
