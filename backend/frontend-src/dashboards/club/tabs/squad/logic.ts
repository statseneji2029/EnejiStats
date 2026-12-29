/** Squad helpers — naming, grouping, per-position headline stats, sorting and the CSV export. */
import { getPosGroup, properCase, type PositionGroup } from '../../lib/format';
import type { SquadPlayer } from '../../types';

export const GROUPS: Array<{ id: PositionGroup; label: string; icon: string; color: string }> = [
  { id: 'Goalkeeper', label: 'Goalkeepers', icon: 'fa-hand-paper', color: '#f59e0b' },
  { id: 'Defender', label: 'Defenders', icon: 'fa-shield-alt', color: '#3b82f6' },
  { id: 'Midfielder', label: 'Midfielders', icon: 'fa-running', color: '#8b5cf6' },
  { id: 'Attacker', label: 'Attackers', icon: 'fa-futbol', color: '#ef4444' },
  { id: 'Other', label: 'Position Not Set', icon: 'fa-user-circle', color: '#6b7280' },
];
export const groupColor = (group: PositionGroup) => GROUPS.find((g) => g.id === group)?.color || '#6b7280';

export const playerName = (p: SquadPlayer): string =>
  String(p.full_name || p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Unnamed player');
export const playerKey = (p: SquadPlayer, index = 0): string => String(p.player_id || p._id || `${playerName(p)}-${index}`);
export const groupOf = (p: SquadPlayer): PositionGroup => {
  const given = String(p.position_group || '') as PositionGroup;
  return GROUPS.some((g) => g.id === given) && given !== 'Other' ? given : getPosGroup(p.position);
};
export const levelOf = (p: SquadPlayer): string => properCase(String(p.player_level || '').replace(/_/g, '-'));
export const isActive = (p: SquadPlayer): boolean => !['inactive', 'suspended', 'released', 'deleted', 'blocked', 'archived'].includes(String(p.status || 'active').toLowerCase());
export const isUnavailable = (p: SquadPlayer): boolean => ['injured', 'unavailable', 'suspended'].includes(String(p.availability || p.status || '').toLowerCase());
export const statusLabel = (p: SquadPlayer): string => properCase(isUnavailable(p) ? String(p.availability || p.status) : String(p.status || 'active'));

export const stat = (p: SquadPlayer, key: string): number => {
  const value = Number(p.stats?.[key]);
  return Number.isFinite(value) ? value : 0;
};
export const hasStats = (p: SquadPlayer): boolean => stat(p, 'matches_played') > 0;
export const ratingOf = (p: SquadPlayer): number | null => {
  const value = Number(p.stats?.average_rating);
  return Number.isFinite(value) && value > 0 ? value : null;
};
export const ratingTone = (rating: number): string => (rating >= 7 ? 'good' : rating >= 5 ? 'fair' : 'low');

/** The two-to-four numbers that matter most for a position, shown on the card and in the detail view. */
export const headlineStats = (p: SquadPlayer): Array<[label: string, key: string]> => {
  switch (groupOf(p)) {
    case 'Goalkeeper': return [['Saves', 'saves'], ['Clean Sheets', 'clean_sheets'], ['Conceded', 'goals_conceded'], ['Pen. Saves', 'penalty_saves']];
    case 'Defender': return [['Tackles Won', 'tackles_won'], ['Interceptions', 'interceptions'], ['Clearances', 'clearances'], ['Aerials Won', 'aerial_duels_won']];
    case 'Midfielder': return [['Passes', 'successful_short_passes'], ['Assists', 'assists'], ['Key Passes', 'key_passes'], ['Dribbles', 'successful_dribbles']];
    default: return [['Goals', 'goals'], ['Assists', 'assists'], ['Shots On Target', 'shots_on_target'], ['Dribbles', 'successful_dribbles']];
  }
};

export type SortKey = 'number' | 'name' | 'age' | 'apps' | 'goals' | 'rating';
export const SORTS: Array<[SortKey, string]> = [
  ['number', 'Shirt number'], ['name', 'Name'], ['age', 'Age'], ['apps', 'Appearances'], ['goals', 'Goals'], ['rating', 'Rating'],
];
const shirt = (p: SquadPlayer) => { const n = Number(p.jersey_number); return Number.isFinite(n) && String(p.jersey_number ?? '') !== '' ? n : 999; };
export const sortPlayers = (list: SquadPlayer[], key: SortKey): SquadPlayer[] => {
  const byName = (a: SquadPlayer, b: SquadPlayer) => playerName(a).localeCompare(playerName(b));
  const sorted = [...list];
  switch (key) {
    case 'name': return sorted.sort(byName);
    case 'age': return sorted.sort((a, b) => (a.age ?? 999) - (b.age ?? 999) || byName(a, b));
    case 'apps': return sorted.sort((a, b) => stat(b, 'matches_played') - stat(a, 'matches_played') || byName(a, b));
    case 'goals': return sorted.sort((a, b) => stat(b, 'goals') - stat(a, 'goals') || stat(b, 'assists') - stat(a, 'assists') || byName(a, b));
    case 'rating': return sorted.sort((a, b) => (ratingOf(b) ?? -1) - (ratingOf(a) ?? -1) || byName(a, b));
    default: return sorted.sort((a, b) => shirt(a) - shirt(b) || byName(a, b));
  }
};

export const squadSummary = (squad: SquadPlayer[]) => {
  const ages = squad.map((p) => p.age).filter((age): age is number => typeof age === 'number');
  const counts = Object.fromEntries(GROUPS.map((g) => [g.id, squad.filter((p) => groupOf(p) === g.id).length])) as Record<PositionGroup, number>;
  return {
    total: squad.length,
    averageAge: ages.length ? (ages.reduce((sum, age) => sum + age, 0) / ages.length).toFixed(1) : '—',
    verified: squad.filter((p) => p.is_verified).length,
    nationalities: new Set(squad.map((p) => p.nationality).filter(Boolean)).size,
    tracked: squad.filter(hasStats).length,
    goals: squad.reduce((sum, p) => sum + stat(p, 'goals'), 0),
    counts,
  };
};

const csvCell = (value: unknown): string => {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;   // spreadsheet formula guard
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** The squad as a spreadsheet-ready CSV: exactly the rows and numbers shown on screen. */
export const squadCsv = (squad: SquadPlayer[]): string => {
  const header = ['No.', 'Player ID', 'Name', 'Position', 'Other Positions', 'Group', 'Level', 'Age', 'Nationality', 'Height (cm)', 'Weight (kg)', 'Preferred Foot',
    'Status', 'Verified', 'Matches', 'Starts', 'Minutes', 'Goals', 'Assists', 'Yellow Cards', 'Red Cards', 'Avg Rating', 'Phone', 'Email'];
  const rows = squad.map((p) => [
    p.jersey_number ?? '', p.player_id, playerName(p), p.position || '', (p.secondary_positions || []).join(' / '), groupOf(p), levelOf(p), p.age ?? '',
    p.nationality || '', p.height ?? '', p.weight ?? '', p.preferred_foot || '', statusLabel(p), p.is_verified ? 'Yes' : 'No',
    stat(p, 'matches_played'), stat(p, 'matches_started'), stat(p, 'minutes_played'), stat(p, 'goals'), stat(p, 'assists'),
    stat(p, 'yellow_cards'), stat(p, 'red_cards'), ratingOf(p) ?? '', p.phone || '', p.email || '',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
};

export const downloadText = (name: string, text: string, type = 'text/csv;charset=utf-8'): void => {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};
