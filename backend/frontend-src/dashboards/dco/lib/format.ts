/** Formatting helpers for the DCO dashboard. Timestamps arrive in UTC and are shown in local time. */
import { kickoffInstant } from '../components/Countdown';
import type { Dict } from '../types';

export const text = (value: unknown): string => {
  const s = value === null || value === undefined ? '' : String(value).trim();
  return s && s !== 'undefined' && s !== 'null' ? s : '';
};
export const titleCase = (value: unknown): string => text(value).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase());
export const first = (...values: unknown[]): string => { for (const v of values) { const s = text(v); if (s) return s; } return ''; };

const parse = (value: unknown): Date | null => {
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
export const timeAgo = (value: unknown): string => {
  const date = parse(value);
  if (!date) return '';
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return formatDate(value);
};
/**
 * Kickoff as a Date. Match dates and times are the local time of the match (West Africa Time unless the
 * record names another timezone) — the same reading the server uses, whatever timezone this phone is in.
 */
export const kickoffOf = (date: string, time: string, timezone?: string): Date | null => {
  const day = /^(\d{4}-\d{2}-\d{2})/.exec(text(date))?.[1];
  const clock = /^(\d{1,2}):(\d{2})/.exec(text(time));
  if (!day) return null;
  const instant = kickoffInstant(day, clock ? `${clock[1].padStart(2, '0')}:${clock[2]}` : '00:00', timezone);
  return instant === null ? null : new Date(instant);
};
export const naira = (value: unknown): string => {
  const amount = Number(value);
  return `₦${(Number.isFinite(amount) ? amount : 0).toLocaleString('en-NG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
};
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
export const initials = (name: string): string => text(name).split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
export const userName = (user: Dict | null | undefined): string => first(user?.full_name, user?.name, user?.username, user?.email) || 'Data Collection Officer';
export const userPhoto = (user: Dict | null | undefined): string => first(user?.photo, user?.profileImage, user?.avatar, user?.profile_photo, user?.profile_photo_url);
export const uid = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
export const errorText = (error: unknown, fallback = 'Something went wrong. Please try again.'): string => (error instanceof Error && error.message ? error.message : fallback);
