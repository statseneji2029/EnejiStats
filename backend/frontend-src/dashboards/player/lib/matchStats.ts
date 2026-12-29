/**
 * Match statistics helpers for the profile tab: position-aware stat cards
 * and the per-match stat matrix. Values come straight from the backend's
 * stats records; nothing is estimated.
 */
import type { StatBlock, StatsSummary } from '../types';
import { toNumber, type PositionGroup } from './format';

export interface StatField { key: string; label: string; isSum?: boolean; components?: string[]; }
export interface StatCategory { id: string; title: string; fields: StatField[]; }
export interface PerfBadge { label: string; bg: string; color: string; }

export const pct = (a: unknown, b: unknown): string => {
  const total = toNumber(b);
  if (!total) return '—';
  return `${((toNumber(a) / total) * 100).toFixed(1)}%`;
};

export const getResultClass = (result?: string): string => {
  const value = String(result || '').toUpperCase();
  if (value === 'W' || value === 'WIN' || value === 'WON') return 'result-w';
  if (value === 'L' || value === 'LOSS' || value === 'LOST') return 'result-l';
  return 'result-d';
};

export const getPerfClass = (score: unknown): string => {
  const value = toNumber(score);
  return value >= 7 ? 'ps-great' : value >= 5 ? 'ps-good' : 'ps-low';
};

export const getMatchPerfBadge = (score: unknown): PerfBadge | null => {
  const value = toNumber(score);
  if (!value) return null;
  const label = `Perf: ${value.toFixed(1)}/10`;
  if (value >= 7) return { label, bg: '#dcfce7', color: '#166534' };
  if (value >= 5) return { label, bg: '#fef9c3', color: '#854d0e' };
  return { label, bg: '#fee2e2', color: '#991b1b' };
};

export const readStat = (stats: StatBlock | null | undefined, keys: string[]): number => {
  const source = stats && typeof stats === 'object' ? stats : {};
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== '') return toNumber(value);
  }
  return 0;
};

export const hasStat = (stats: StatBlock | null | undefined, keys: string[]): boolean => {
  const source = stats && typeof stats === 'object' ? stats : {};
  return keys.some((key) => source[key] !== undefined && source[key] !== null && source[key] !== '');
};

/** Pass completion from component counters, falling back to stored aggregates on older records. */
export const passCompletion = (stats: StatBlock | null | undefined): string => {
  const shortDone = readStat(stats, ['successful_short_passes', 'completed_short_passes', 'short_passes_completed']);
  const shortMiss = readStat(stats, ['unsuccessful_short_passes', 'failed_short_passes', 'short_passes_failed']);
  const longDone = readStat(stats, ['successful_long_passes', 'completed_long_passes', 'long_passes_completed']);
  const longMiss = readStat(stats, ['unsuccessful_long_passes', 'failed_long_passes', 'long_passes_failed']);
  const hasParts = hasStat(stats, [
    'successful_short_passes', 'completed_short_passes', 'short_passes_completed', 'unsuccessful_short_passes', 'failed_short_passes', 'short_passes_failed',
    'successful_long_passes', 'completed_long_passes', 'long_passes_completed', 'unsuccessful_long_passes', 'failed_long_passes', 'long_passes_failed',
  ]);
  const total = hasParts ? shortDone + shortMiss + longDone + longMiss : readStat(stats, ['passes_attempted', 'total_passes_attempted', 'pass_attempts', 'passes', 'total_passes']);
  const completed = hasParts ? shortDone + longDone : readStat(stats, ['passes_completed', 'completed_passes', 'successful_passes']);
  return pct(completed, total);
};

/** The three position-specific headline cards on the profile. */
export const getPosSpecificProfileStats = (group: PositionGroup, season: StatBlock, summary: StatsSummary): Array<[icon: string, label: string, value: string | number]> => {
  const n = (key: string, ...alt: string[]) => readStat(season, [key, ...alt]);
  if (group === 'Goalkeeper') return [['fa-hands', 'Saves', n('saves')], ['fa-shield-halved', 'Goals Conceded', n('goals_conceded')], ['fa-list-check', 'Clean Sheets', n('clean_sheets')]];
  if (group === 'Defender') return [['fa-shield', 'Tackles Won', n('tackles_won')], ['fa-ban', 'Interceptions', n('interceptions')], ['fa-arrow-up', 'Clearances', n('clearances')]];
  if (group === 'Midfielder') {
    const accuracy = passCompletion(season);
    return [
      ['fa-arrow-right-arrow-left', 'Pass Acc.', accuracy !== '—' ? accuracy : summary.passCompletion || '—'],
      ['fa-key', 'Key Passes', n('key_passes')],
      ['fa-person-running', 'Dribbles Won', n('successful_dribbles', 'dribbles_successful')],
    ];
  }
  return [['fa-futbol', 'Goals', n('goals')], ['fa-handshake', 'Assists', n('assists')], ['fa-bullseye', 'Shots On Target', n('shots_on_target')]];
};

export const STAT_SCHEMA: StatCategory[] = [
  { id: 'attack', title: 'ATTACK', fields: [
    { key: 'goals', label: 'Goals' }, { key: 'assists', label: 'Assists' },
    { key: 'shots_on_target', label: 'Shots On Target' }, { key: 'shots_off_target', label: 'Shots Off Target' },
    { key: 'successful_dribbles', label: 'Succ. Dribbles' }, { key: 'unsuccessful_dribbles', label: 'Unsucc. Dribbles' },
    { key: 'successful_crosses', label: 'Succ. Crosses' }, { key: 'unsuccessful_crosses', label: 'Unsucc. Crosses' },
    { key: 'fouls_won', label: 'Fouls Won' },
  ] },
  { id: 'teamPlay', title: 'TEAM PLAY', fields: [
    { key: 'successful_short_passes', label: 'Succ. Short Pass' }, { key: 'unsuccessful_short_passes', label: 'Unsucc. Short Pass' },
    { key: 'successful_long_passes', label: 'Succ. Long Pass' }, { key: 'unsuccessful_long_passes', label: 'Unsucc. Long Pass' },
    { key: 'passes', label: 'Total Passes', isSum: true, components: ['successful_short_passes', 'unsuccessful_short_passes', 'successful_long_passes', 'unsuccessful_long_passes'] },
    { key: 'dispossessed', label: 'Dispossessed' },
  ] },
  { id: 'defence', title: 'DEFENCE', fields: [
    { key: 'tackles_won', label: 'Tackles Won' }, { key: 'tackles_lost', label: 'Tackles Lost' },
    { key: 'interceptions', label: 'Interceptions' }, { key: 'clearances', label: 'Clearances' },
    { key: 'aerial_duels_won', label: 'Aerial Duels Won' }, { key: 'aerial_duels_lost', label: 'Aerial Duels Lost' },
  ] },
  { id: 'goalkeeping', title: 'GOALKEEPING', fields: [
    { key: 'saves', label: 'Saves' }, { key: 'goals_conceded', label: 'Goals Conceded' },
    { key: 'clean_sheets', label: 'Clean Sheets' }, { key: 'penalty_saves', label: 'Penalty Saves' },
  ] },
  { id: 'discipline', title: 'DISCIPLINE', fields: [
    { key: 'yellow_cards', label: 'Yellow Cards' }, { key: 'red_cards', label: 'Red Cards' },
    { key: 'fouls_given', label: 'Fouls Given' }, { key: 'offsides', label: 'Offsides' },
  ] },
];

const POSITION_CATEGORY_ORDER: Record<PositionGroup, string[]> = {
  Goalkeeper: ['goalkeeping', 'teamPlay', 'defence', 'discipline', 'attack'],
  Defender: ['defence', 'teamPlay', 'discipline', 'attack', 'goalkeeping'],
  Midfielder: ['teamPlay', 'defence', 'discipline', 'attack', 'goalkeeping'],
  Attacker: ['attack', 'teamPlay', 'defence', 'discipline', 'goalkeeping'],
  Outfield: ['teamPlay', 'defence', 'discipline', 'attack', 'goalkeeping'],
};
const CATEGORY_LIBRARY: Record<string, StatCategory> = Object.fromEntries(STAT_SCHEMA.map((category) => [category.id, category]));

export const getStatValue = (stats: StatBlock | null | undefined, field: StatField): number => {
  if (!stats) return 0;
  if (field.isSum) return (field.components || []).reduce((total, key) => total + toNumber(stats[key]), 0);
  return toNumber(stats[field.key]);
};

const categoryHasData = (stats: StatBlock, category: StatCategory): boolean => category.fields.some((field) => getStatValue(stats, field) > 0);

/** Categories ordered for the player's position; out-of-position groups appear only when they hold data. */
export const getStatSchema = (group: PositionGroup, stats: StatBlock = {}): StatCategory[] => {
  const order = POSITION_CATEGORY_ORDER[group] || POSITION_CATEGORY_ORDER.Outfield;
  const optional = group === 'Goalkeeper' ? 'attack' : 'goalkeeping';
  return order.map((id) => CATEGORY_LIBRARY[id]).filter((category) => category && (category.id !== optional || categoryHasData(stats, category)));
};
