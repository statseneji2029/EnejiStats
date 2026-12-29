/** Formatting and small pure helpers used by the club dashboard tabs. */
import type { Club, Dict } from '../types';

type DateInput = string | number | Date | null | undefined;

const toDate = (value: DateInput): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** Server timestamps are UTC; they are rendered in the visitor's local time. */
export const fmtDate = (value: DateInput): string => {
  const date = toDate(value);
  if (!date) return value ? String(value) : '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtDateTime = (value: DateInput): string => {
  const date = toDate(value);
  if (!date) return value ? String(value) : '—';
  return date.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export const timeAgo = (value: DateInput): string => {
  const date = toDate(value);
  if (!date) return '—';
  const seconds = (Date.now() - date.getTime()) / 1000;
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
};

export const calcAge = (dob: DateInput): number | null => {
  const date = toDate(dob);
  if (!date) return null;
  return Math.floor((Date.now() - date.getTime()) / (365.25 * 24 * 3600 * 1000));
};

export const daysUntil = (value: DateInput): number => {
  const date = toDate(value);
  if (!date) return 0;
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / 86400000));
};

export const toNumber = (value: unknown, fallback = 0): number => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

/** Decimal-safe currency formatting. The backend prices everything in Nigerian Naira. */
export const formatMoney = (amount: unknown, currency = 'NGN'): string => {
  const value = toNumber(amount);
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `₦${value.toLocaleString()}`;
  }
};

export const extractYouTubeId = (url: string): string | null => {
  const match = String(url || '').match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : null;
};

const FLAG_CODES: Record<string, string> = {
  Nigeria: 'ng', Ghana: 'gh', Kenya: 'ke', Tanzania: 'tz', 'South Africa': 'za', Egypt: 'eg', Senegal: 'sn', 'Ivory Coast': 'ci',
  Cameroon: 'cm', Morocco: 'ma', Ethiopia: 'et', Uganda: 'ug', Rwanda: 'rw', Zambia: 'zm', Zimbabwe: 'zw', Tunisia: 'tn', Algeria: 'dz',
  Angola: 'ao', Mozambique: 'mz', Mali: 'ml', 'Burkina Faso': 'bf', Niger: 'ne', Chad: 'td', Sudan: 'sd', Somalia: 'so', Liberia: 'lr',
  'Sierra Leone': 'sl', Guinea: 'gn', Benin: 'bj', Togo: 'tg', Gabon: 'ga', Congo: 'cg', 'DR Congo': 'cd', Namibia: 'na', Botswana: 'bw', Malawi: 'mw',
};
export const getFlagUrl = (nationality?: string): string | null => {
  const code = nationality ? FLAG_CODES[nationality] : undefined;
  return code ? `https://flagcdn.com/24x18/${code}.png` : null;
};

export type PositionGroup = 'Goalkeeper' | 'Defender' | 'Midfielder' | 'Attacker' | 'Other';

/** Works for position codes (GK, CB, ST) and the full names registration stores (Goalkeeper, Centre Back …). */
export const getPosGroup = (position?: string): PositionGroup => {
  if (!position) return 'Other';
  const p = String(position).toUpperCase().trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (['GK', 'G', 'GOALIE'].includes(p) || p.includes('KEEPER')) return 'Goalkeeper';
  // Midfield and defence are tested first: "Attacking Midfielder" is a midfielder and "Left Wing Back" a defender.
  if (['CM', 'CDM', 'CAM', 'DM', 'AM', 'LM', 'RM', 'LCM', 'RCM', 'MID'].includes(p) || p.includes('MIDFIELD')) return 'Midfielder';
  if (['CB', 'LB', 'RB', 'LWB', 'RWB', 'LCB', 'RCB', 'SW', 'D'].includes(p) || /BACK|DEFEN|SWEEPER/.test(p)) return 'Defender';
  if (['ST', 'CF', 'SS', 'LW', 'RW', 'F', 'FW', 'LS', 'RS'].includes(p) || /FORWARD|STRIKER|WINGER|WING|ATTACK/.test(p)) return 'Attacker';
  return 'Other';
};

/** "semi-professional" → "Semi-Professional". */
export const properCase = (value: unknown): string =>
  String(value ?? '').replace(/_/g, ' ').replace(/(^|[\s\-/(])([a-zà-ÿ])/g, (_m, gap: string, ch: string) => gap + ch.toUpperCase());

/* ── Club identity ──────────────────────────────────────────── */
export const clubName = (club: Club | null | undefined): string => String(club?.club_name || club?.name || 'Club');
export const clubUid = (club: Club | null | undefined): string => String(club?.club_id || club?.user_id || club?._id || '');
export const clubLevelRaw = (club: Club | null | undefined): string =>
  String(club?.club_category || club?.club_level || club?.category || club?.level || '').trim();
export const clubLevel = (club: Club | null | undefined): string => properCase(clubLevelRaw(club).replace(/_/g, '-'));
export const clubNickname = (club: Club | null | undefined): string => String(club?.club_nickname || club?.nickname || '');
export const clubFounded = (club: Club | null | undefined): string => String(club?.founded_year || club?.founded || club?.year_established || '');
export const clubGround = (club: Club | null | undefined): string => String(club?.home_ground || club?.stadium || '');
export const clubPhone = (club: Club | null | undefined): string => String(club?.phone || club?.club_phone || '');
export const clubEmail = (club: Club | null | undefined): string => String(club?.club_email || club?.email || '');

/** Neutral shield drawn locally, used when a club has no badge or the badge fails to load. */
export const badgeFallback = (name: string, size = 200): string => {
  const initials = (name || 'C').split(/\s+/).map((part) => part[0]).join('').slice(0, 3).toUpperCase() || 'C';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><path d="M50 4 90 18v30c0 24-17 40-40 48C27 88 10 72 10 48V18z" fill="#004aad"/><path d="M50 10 84 22v26c0 20-14 34-34 41-20-7-34-21-34-41V22z" fill="#0b5fd0"/><text x="50" y="52" text-anchor="middle" dominant-baseline="middle" font-family="Segoe UI,Arial,sans-serif" font-size="${initials.length > 2 ? 24 : 30}" font-weight="800" fill="#fff">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};
export const clubBadge = (club: Club | null | undefined): string =>
  String(club?.photo_url || club?.badge_url || club?.logo || club?.photo || '') || badgeFallback(clubName(club));

/** Neutral initials avatar drawn locally, used when a player has no photo or the photo fails to load. */
export const initialsAvatar = (name: string, size = 160): string => {
  const initials = (name || 'P').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'P';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#004aad"/><text x="50" y="54" text-anchor="middle" dominant-baseline="middle" font-family="Segoe UI,Arial,sans-serif" font-size="42" font-weight="700" fill="#fff">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

/** Swap a broken image for a local fallback exactly once. */
export const imageFallback = (fallback: string) => (event: Event) => {
  const img = event.currentTarget as HTMLImageElement;
  if (img.dataset.fallbackApplied) return;
  img.dataset.fallbackApplied = '1';
  img.src = fallback;
};
export const hideOnError = (event: Event) => { (event.currentTarget as HTMLElement).style.display = 'none'; };

export const profileCompleteness = (club: Club | null | undefined): number => {
  if (!club) return 0;
  const fields = [
    club.club_name, clubFounded(club), club.country, clubGround(club), clubPhone(club), clubEmail(club), club.bio,
    club.photo_url || club.badge_url || club.logo || club.photo, clubLevelRaw(club),
  ];
  return Math.round((fields.filter(Boolean).length / fields.length) * 100);
};

export const copyText = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fall through to the legacy path */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;opacity:0;';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch { return false; }
};

/** Match result from the club's point of view: 'W' | 'D' | 'L' | ''. */
export const resultOf = (match: Dict, club: Club | null | undefined): string => {
  const given = String(match.result || '').toUpperCase();
  if (['W', 'WIN'].includes(given)) return 'W';
  if (['L', 'LOSS'].includes(given)) return 'L';
  if (['D', 'DRAW'].includes(given)) return 'D';
  const home = Number(match.home_score), away = Number(match.away_score);
  if (!Number.isFinite(home) || !Number.isFinite(away) || match.home_score === null || match.away_score === null || match.home_score === '' || match.away_score === '') return '';
  const side = String(match.club_side || '').toLowerCase()
    || (String(match.home_club_id || '') === clubUid(club) || String(match.home_team || '').toLowerCase() === clubName(club).toLowerCase() ? 'home'
      : String(match.away_club_id || '') === clubUid(club) || String(match.away_team || '').toLowerCase() === clubName(club).toLowerCase() ? 'away' : '');
  if (!side) return '';
  const mine = side === 'home' ? home : away, theirs = side === 'home' ? away : home;
  return mine > theirs ? 'W' : mine < theirs ? 'L' : 'D';
};
