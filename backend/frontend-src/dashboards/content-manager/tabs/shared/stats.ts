/** Reads the fields of one recorded match (GET /content-manager/players/{id}/stats → matches[]). */
import { first } from '../../lib/format';
import type { PlayerStatsMatch } from '../../types';

/** First of the named statistics that the match actually carries; null when it carries none of them. */
export const statValue = (match: PlayerStatsMatch, ...keys: string[]): number | string | null => {
  const sources = [match.stats, match.player?.stats, match.player];
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const key of keys) {
      const value = (source as Record<string, unknown>)[key];
      if (value !== undefined && value !== null && value !== '' && typeof value !== 'object') return value as number | string;
    }
  }
  return null;
};

/** As statValue, counting a statistic that was not recorded as 0 (totals only). */
export const statOf = (match: PlayerStatsMatch, ...keys: string[]): number | string => statValue(match, ...keys) ?? 0;

export const matchFacts = (match: PlayerStatsMatch) => {
  const m = match.match || {};
  const homeScore = first(m.home_score, m.homeScore, match.home_score);
  const awayScore = first(m.away_score, m.awayScore, match.away_score);
  return {
    home: String(first(m.home_team, m.homeTeam, 'Home')),
    away: String(first(m.away_team, m.awayTeam, 'Away')),
    hasScore: homeScore !== '' && awayScore !== '',
    homeScore, awayScore,
    score: homeScore !== '' && awayScore !== '' ? `${homeScore}–${awayScore}` : 'vs',
    date: first(m.match_date, m.date, match.submitted_at),
    competition: String(first(m.competition, m.match_type, '')),
    minutes: first(match.player?.minutes_played, match.minutes_played, match.stats?.minutes_played),
    rating: first(match.performance_score, match.player?.performance_score, '—'),
  };
};

export const matchLabel = (match: PlayerStatsMatch): string => {
  const facts = matchFacts(match);
  return `${facts.home} ${facts.score} ${facts.away}`;
};
