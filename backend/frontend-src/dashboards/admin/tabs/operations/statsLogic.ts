/** Rules for the stats-request queue: status groups, which actions a row allows, sorting and search. */
import { pick } from '../../lib/format';
import type { Dict } from '../../types';

export type StatsGroup = 'pending' | 'assigned' | 'completed' | 'closed' | 'review' | 'all';

export const statusOf = (row: Dict): string => String(row.status || 'pending').toLowerCase().replace(/[\s-]+/g, '_');
export const requestId = (row: Dict): string => String(pick(row, ['action_request_id', 'request_id', 'reference_id', '_id']));
export const isPlayerRow = (row: Dict): boolean =>
  !!row._embedded_player_request || ['entity_type', 'request_type', 'requester_type'].some((key) => String(row[key] || '').toLowerCase() === 'player') || (!!row.player_id && !row.club_id) || row.submitted_by_role === 'player';
export const entityName = (row: Dict): string =>
  String(isPlayerRow(row) ? pick(row, ['player_name', 'player_id'], 'Unknown player') : pick(row, ['club_name', 'requested_by_name', 'club_id'], 'Unknown club'));

const IN_WORK = ['assigned', 'accepted', 'in_progress', 'pending_approval', 'submitted_for_review', 'submitted'];
const VOID = ['rejected', 'cancelled', 'canceled', 'declined', 'expired'];

export const groupOf = (row: Dict): Exclude<StatsGroup, 'all' | 'review'> => {
  const status = statusOf(row);
  if (status === 'completed' || status === 'approved') return 'completed';
  if (VOID.includes(status)) return 'closed';
  if (IN_WORK.includes(status)) return 'assigned';
  return 'pending';
};
export const needsTokenReview = (row: Dict): boolean => !!row.token_review_required;

/** Pending rows can be assigned or rejected; rows in work can be completed; flagged rows need a token decision. */
export const actionsFor = (row: Dict): { assign: boolean; reject: boolean; complete: boolean; resolve: boolean } => {
  const group = groupOf(row);
  const flagged = needsTokenReview(row);
  return { assign: group === 'pending' && !flagged, reject: group === 'pending' && !flagged, complete: group === 'assigned' && !flagged, resolve: flagged };
};

export const kickoffMs = (row: Dict): number => {
  const date = String(row.match_date || row.event_date || '').slice(0, 10);
  if (!date) return Number.MAX_SAFE_INTEGER;
  const value = new Date(`${date}T${String(row.match_time || '00:00').slice(0, 5)}`).getTime();
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
};
export const isUrgent = (row: Dict, now = Date.now()): boolean => groupOf(row) === 'pending' && kickoffMs(row) >= now && kickoffMs(row) - now <= 86400000;

export const matchesSearch = (row: Dict, term: string): boolean => {
  if (!term) return true;
  const haystack = [row.player_name, row.club_name, row.home_team, row.away_team, row.request_id, row.reference_id, row.match_id, row.venue_name, row.venue_address, row.assigned_dco_name, row.requested_by_name, row.player_id, row.club_id]
    .filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(term.toLowerCase());
};

export const venueLine = (row: Dict): string =>
  [pick(row, ['venue_name', 'venue_address', 'venue', 'stadium']), row.venue_lga || row.venue_city, row.venue_state, row.venue_country].filter(Boolean).join(', ');
