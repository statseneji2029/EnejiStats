/**
 * The scout API returns stored records as they are. Older records use camelCase
 * names and newer ones snake_case, so every field is read from whichever name holds it.
 */
import { profilePositions } from './positions';
import { first, parse, text, titleCase } from './format';
import type { Dict, Notice, ScoutClub, ScoutPlayer, ScoutReport, StatsSummary, WatchEntry } from '../types';

const yes = (value: unknown): boolean => value === true || value === 'true' || value === 1;
export const strings = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.map(text).filter(Boolean);
  const raw = text(value);
  if (!raw) return [];
  if (raw.startsWith('[')) { try { return (JSON.parse(raw) as unknown[]).map(text).filter(Boolean); } catch { /* plain text */ } }
  return raw.split(',').map((part) => part.trim()).filter(Boolean);
};

export const ageFrom = (dob: unknown): number | null => {
  const born = parse(dob);
  if (!born) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now.getMonth() < born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() < born.getDate())) age -= 1;
  return age > 0 && age < 100 ? age : null;
};

/** The age line of a card: the exact age, or the range when the player hides their date of birth. */
export const ageLabel = (player: Pick<ScoutPlayer, 'age' | 'ageHidden' | 'ageRange'>): string =>
  (player.ageHidden ? (player.ageRange ? `Age ${player.ageRange}` : '') : player.age !== null ? `${player.age} yrs` : '');
/** The age cell of a table: the exact age, the range, or that the player hides it. */
export const ageCell = (player: Pick<ScoutPlayer, 'age' | 'ageHidden' | 'ageRange'>): string =>
  (player.ageHidden ? (player.ageRange ? `${player.ageRange} (hidden by player)` : 'Hidden by player') : player.age !== null ? String(player.age) : '');

export function toPlayer(doc: Dict): ScoutPlayer {
  // The server applies the player's Privacy Settings (privacy.py) and reports the outcome in dob_visible.
  const dobVisible = doc.dob_visible === true || doc.dob_visible === 'true';
  const dob = dobVisible ? first(doc.dob, doc.date_of_birth, doc.dateOfBirth) : '';
  const registered = profilePositions(doc);
  return {
    id: first(doc.player_id, doc.user_id, doc.unique_id, doc._id, doc.id),
    name: first(doc.full_name, doc.name, [doc.first_name ?? doc.firstName, doc.middle_name ?? doc.middleName, doc.last_name ?? doc.lastName].map(text).filter(Boolean).join(' ')) || 'Unnamed player',
    photo: first(doc.profile_photo, doc.photo_url, doc.photoUrl, doc.avatar, doc.photo, doc.profile_picture),
    // One primary position, any number of secondary; the group always comes from the primary.
    position: registered.primary,
    positionGroup: registered.category,
    otherPositions: registered.secondary,
    club: first(doc.current_club, doc.currentClub, doc.club, doc.club_name),
    level: first(doc.player_level, doc.playing_category, doc.playingCategory, doc.category, doc.level),
    nationality: first(doc.nationality), country: first(doc.country), state: first(doc.state), lga: first(doc.lga, doc.city),
    age: ageFrom(dob), dob, gender: first(doc.gender), ageHidden: !dobVisible, ageRange: first(doc.age_range),
    height: first(doc.height, doc.height_cm), weight: first(doc.weight, doc.weight_kg),
    foot: first(doc.dominant_foot, doc.dominantFoot, doc.preferred_foot),
    verified: yes(doc.is_verified) || yes(doc.verified) || yes(doc.liveness_verified),
    hasAgent: yes(doc.has_agent) || !!text(doc.agent_id),
    bio: first(doc.bio, doc.about),
  };
}

export function toClub(doc: Dict): ScoutClub {
  return {
    id: first(doc.club_id, doc.user_id, doc.unique_id, doc._id, doc.id),
    name: first(doc.club_name, doc.full_name, doc.name) || 'Unnamed club',
    nickname: first(doc.club_nickname, doc.nickname),
    logo: first(doc.logo_url, doc.photo_url, doc.logo, doc.badge, doc.avatar),
    category: first(doc.category, doc.club_category, doc.club_level, doc.level),
    country: first(doc.country), state: first(doc.state), lga: first(doc.lga), city: first(doc.city),
    founded: first(doc.founded, doc.year_founded, doc.founded_year), league: first(doc.league, doc.division),
    status: first(doc.registration_status, doc.approval_status, doc.status),
    verified: yes(doc.is_verified) || yes(doc.verified),
    address: first(doc.detailed_address, doc.address), bio: first(doc.bio, doc.about, doc.description),
  };
}

export const toWatch = (doc: Dict): WatchEntry | null => (doc.player ? {
  entryId: first(doc._id, doc.id), addedAt: first(doc.added_at, doc.created_at), player: toPlayer(doc.player),
} : null);

export function toSummary(data: Dict): StatsSummary {
  const stats: Record<string, number> = {};
  Object.entries((data.stats ?? {}) as Dict).forEach(([key, value]) => {
    const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (Number.isFinite(number)) stats[key] = number;
  });
  return { matches: Number(data.matches_played) || 0, score: Number(data.performance_score) || 0, ratedMatches: Number(data.rated_matches) || 0, stats };
}

export const toReport = (doc: Dict): ScoutReport => ({
  id: first(doc._id, doc.id), type: first(doc.report_type), title: first(doc.title) || `${titleCase(doc.report_type)} report`,
  notes: first(doc.notes), createdAt: first(doc.created_at), playerId: first(doc.player_id), clubId: first(doc.club_id),
  compareIds: Array.isArray(doc.compare_player_ids) ? doc.compare_player_ids.map(text) : [], content: (doc.content ?? {}) as Dict, raw: doc,
});

export const toNotice = (doc: Dict): Notice => ({
  id: first(doc._id, doc.id), title: first(doc.title) || titleCase(doc.type) || 'Notification', message: first(doc.message, doc.body),
  type: first(doc.type), read: yes(doc.read) || yes(doc.isRead), createdAt: first(doc.created_at, doc.createdAt),
});

export const placeOf = (item: { lga?: string; city?: string; state?: string; country?: string }): string =>
  [item.city, item.lga, item.state, item.country].map(text).filter((part, index, all) => part && all.indexOf(part) === index).join(', ');

/** Label for a statistic key such as `pass_accuracy`. */
export const statLabel = (key: string): string => titleCase(key.replace(/_pct$|_percentage$/, ' %'));
export const statValue = (value: number): string => (Number.isInteger(value) ? value.toLocaleString() : value.toFixed(1));
/** Statistics where a lower number is better, for highlighting the best value in a comparison. */
export const LOWER_IS_BETTER = /(yellow|red|foul|conceded|error|offside|dispossess|lost|own_goal)/i;
