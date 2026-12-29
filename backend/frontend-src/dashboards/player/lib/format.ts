/** Formatting and small pure helpers shared by the player dashboard tabs. */
import type { Achievement, Player } from '../types';
import { positionCategory, profilePositions } from './positions';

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

export type PositionGroup = 'Goalkeeper' | 'Defender' | 'Midfielder' | 'Attacker' | 'Outfield';

export const getPosGroup = (position?: string): PositionGroup => {
  if (!position) return 'Outfield';
  // Codes, lineup slots and "LB (CM)" report text resolve through the catalogue first.
  const known = positionCategory(String(position).split('(')[0]);
  if (known) return known;
  const p = String(position).toUpperCase().trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (['GK', 'G', 'GOALKEEPER', 'GOAL KEEPER', 'GOALIE'].includes(p) || p.includes('KEEPER')) return 'Goalkeeper';
  if (['ST', 'CF', 'SS', 'LW', 'RW', 'CAM', 'F', 'FW', 'FORWARD', 'STRIKER', 'WINGER', 'WING'].includes(p) || p.includes('FORWARD') || p.includes('WINGER')) return 'Attacker';
  if (['CM', 'CDM', 'LM', 'RM', 'AM', 'MID', 'MIDFIELDER'].includes(p) || p.includes('MIDFIELD')) return 'Midfielder';
  if (['CB', 'LB', 'RB', 'LWB', 'RWB', 'D', 'DEFENDER', 'FULLBACK', 'FULL BACK'].includes(p) || p.includes('BACK') || p.includes('DEFEN')) return 'Defender';
  return 'Outfield';
};

/* ── Player identity ────────────────────────────────────────── */
export const playerUid = (player: Player | null | undefined): string =>
  String(player?.user_id || player?.player_id || player?._id || '');

export const playerFullName = (player: Player | null | undefined): string =>
  [player?.firstName || player?.first_name, player?.middleName || player?.middle_name, player?.lastName || player?.last_name]
    .filter(Boolean).join(' ') || 'Player';

export const playerShortName = (player: Player | null | undefined): string =>
  `${player?.firstName || player?.first_name || ''} ${player?.lastName || player?.last_name || ''}`.trim();

/** Playing level as stored by registration (`player_level`) or older records (`playing_category` / `category`). */
export const playerCategoryRaw = (player: Player | null | undefined): string =>
  String(player?.playing_category || player?.category || player?.player_level || player?.playerLevel || '').trim();

/** Display form, e.g. "semi-professional" → "Semi-Professional". */
export const playerCategory = (player: Player | null | undefined): string =>
  playerCategoryRaw(player).replace(/_/g, '-').replace(/(^|[\s-])([a-z])/g, (_m, gap: string, ch: string) => gap + ch.toUpperCase());

/** Theme key for body.cat-* (professional, semi-professional, academy, university, local, other). */
export const playerCategoryKey = (player: Player | null | undefined): string => {
  const key = playerCategoryRaw(player).toLowerCase().replace(/[\s_]+/g, '-');
  if (key === 'semi-pro') return 'semi-professional';
  if (key === 'others') return 'other';
  return key || 'professional';
};

/** "CAM (LW, RW)" — primary position followed by any different secondary positions. */
export const playerPositionDisplay = (player: Player | null | undefined, empty = 'N/A'): string => {
  // One primary outside the bracket, secondaries inside: "LB (CM, RM)" (lib/positions.ts).
  return profilePositions(player).display || empty;
};
/** Goalkeeper / Defender / Midfielder / Attacker, always read from the primary position. */
export const playerPositionCategory = (player: Player | null | undefined): string => profilePositions(player).category;

/** Neutral initials avatar drawn locally, used when a player has no photo or the photo fails to load. */
export const initialsAvatar = (name: string, size = 225): string => {
  const initials = (name || 'P').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'P';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#004aad"/><text x="50" y="54" text-anchor="middle" dominant-baseline="middle" font-family="Segoe UI,Arial,sans-serif" font-size="42" font-weight="700" fill="#fff">${initials}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

export const playerPhoto = (player: Player | null | undefined): string =>
  player?.photo_url || player?.photo || player?.profile_image || player?.profileImage || initialsAvatar(playerShortName(player) || 'P');

/** Swap a broken image for a local fallback exactly once. */
export const imageFallback = (fallback: string) => (event: Event) => {
  const img = event.currentTarget as HTMLImageElement;
  if (img.dataset.fallbackApplied) return;
  img.dataset.fallbackApplied = '1';
  img.src = fallback;
};
export const hideOnError = (event: Event) => { (event.currentTarget as HTMLElement).style.display = 'none'; };

export const profileCompleteness = (player: Player | null | undefined): number => {
  if (!player) return 0;
  const fields = [
    player.first_name || player.firstName, player.last_name || player.lastName, player.dob, player.nationality, player.height,
    player.preferred_position || player.preferredPosition, player.bio, player.phone,
    player.photo_url || player.photo || player.profileImage, player.current_club || player.club,
  ];
  return Math.round((fields.filter(Boolean).length / fields.length) * 100);
};

/* ── Achievements ───────────────────────────────────────────── */
const ACHIEVEMENT_ICON_ALIASES: Record<string, string> = {
  shield: 'fa-shield-alt', 'shield-alt': 'fa-shield-alt', 'shield-halved': 'fa-shield-alt',
  defense: 'fa-shield-alt', defence: 'fa-shield-alt', attack: 'fa-bolt', speed: 'fa-running',
  football: 'fa-futbol', goalkeeper: 'fa-hand-paper', accuracy: 'fa-bullseye',
  teamwork: 'fa-users', star: 'fa-star', trophy: 'fa-trophy', medal: 'fa-medal',
  award: 'fa-award', leadership: 'fa-crown', progress: 'fa-chart-line',
  dedication: 'fa-heart', national: 'fa-flag', certificate: 'fa-certificate',
};

const normalizeAchievementIcon = (value: unknown, category: unknown): string => {
  const raw = String(value || '').trim().toLowerCase().replace(/^fas\s+/, '');
  const key = raw.replace(/^fa-/, '');
  if (ACHIEVEMENT_ICON_ALIASES[key]) return ACHIEVEMENT_ICON_ALIASES[key];
  if (raw.startsWith('fa-')) return raw;
  const categoryKey = String(category || '').toLowerCase().replace(/[^a-z]/g, '');
  return ACHIEVEMENT_ICON_ALIASES[categoryKey] || 'fa-trophy';
};

/** Accepts the string, object or list shapes stored over time and returns card-ready achievements. */
export const normalizeAchievements = (raw: unknown): Achievement[] => {
  const values: unknown[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return values.map((item, index): Achievement => {
    if (typeof item === 'string') {
      return { id: `achievement-${index}`, title: item.trim(), description: '', category: 'Achievement', date: null, icon: 'fa-trophy' };
    }
    const value = (item || {}) as Record<string, any>;
    return {
      ...value,
      id: String(value.id || value._id || `achievement-${index}`),
      title: String(value.title || value.name || value.achievement || value.award || value.label || 'Achievement'),
      description: String(value.description || value.details || value.notes || ''),
      category: String(value.category || value.type || 'Achievement'),
      date: value.date || value.awarded_on || value.year || null,
      icon: normalizeAchievementIcon(value.icon, value.category || value.type),
    };
  }).filter((item) => item.title);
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
