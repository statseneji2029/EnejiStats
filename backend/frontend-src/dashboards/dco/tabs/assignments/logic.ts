/** Assignment rules shared by the Assignments tab, the Overview and the tracker. No data is invented here. */
import { first, kickoffOf, text, titleCase } from '../../lib/format';
import { positionCode } from '../../lib/positions';
import type { Assignment, AssignmentStatus, Dict } from '../../types';

const CLUB_KINDS = new Set(['club', 'team', 'match', 'club_match', 'club_tracking', 'club_request']);
const STATUS_ALIASES: Record<string, AssignmentStatus> = {
  pending: 'assigned', assigned: 'assigned', accepted: 'accepted', in_progress: 'in_progress', live: 'in_progress',
  pending_approval: 'pending_approval', pending_validation: 'pending_approval', submitted: 'pending_approval',
  completed: 'completed', complete: 'completed', approved: 'completed', declined: 'declined', rejected: 'rejected',
  cancelled: 'cancelled', canceled: 'cancelled', expired: 'expired',
};
export const STATUS_LABEL: Record<AssignmentStatus, string> = {
  assigned: 'Awaiting your response', accepted: 'Accepted', in_progress: 'In progress', pending_approval: 'Awaiting approval',
  completed: 'Completed', declined: 'Declined', rejected: 'Sent back', cancelled: 'Cancelled', expired: 'Expired',
};
export const STATUS_TONE: Record<AssignmentStatus, string> = {
  assigned: 'badge-yellow', accepted: 'badge-blue', in_progress: 'badge-green', pending_approval: 'badge-yellow',
  completed: 'badge-green', declined: 'badge-red', rejected: 'badge-red', cancelled: 'badge-red', expired: 'badge-red',
};
const OPEN: AssignmentStatus[] = ['assigned', 'accepted', 'in_progress', 'rejected'];

const flag = (value: unknown): boolean | null => {
  if (value === true || value === false) return value;
  const s = text(value).toLowerCase();
  if (['true', '1', 'yes', 'enabled', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'disabled', 'off'].includes(s)) return false;
  return null;
};
const score = (value: unknown): number | null => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));

export function normalizeAssignment(raw: Dict): Assignment {
  const request: Dict = raw.stats_request && typeof raw.stats_request === 'object' ? raw.stats_request : {};
  const pick = (...keys: string[]) => first(...keys.map((key) => raw[key]), ...keys.map((key) => request[key]));
  const explicit = pick('entityType', 'entity_type', 'requestType', 'request_type').toLowerCase();
  const playerId = pick('playerId', 'player_id');
  const kind: Assignment['kind'] = CLUB_KINDS.has(explicit) ? 'club' : explicit === 'player' ? 'player' : playerId || pick('playerName', 'player_name') ? 'player' : 'club';
  const rawStatus = pick('status').toLowerCase().replace(/[\s-]+/g, '_') || 'assigned';
  let status: AssignmentStatus = STATUS_ALIASES[rawStatus] ?? 'assigned';
  const matchDate = pick('matchDate', 'match_date').slice(0, 10);
  const matchTime = pick('matchTime', 'match_time').slice(0, 5);
  // Work that was never started and whose match day has passed can no longer be tracked.
  if (OPEN.includes(status) && status !== 'rejected' && matchDate) {
    const today = new Date();
    const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    if (matchDate < stamp) status = 'expired';
  }
  const homeTeam = pick('homeTeam', 'home_team', 'homeClub', 'home_club');
  const awayTeam = pick('awayTeam', 'away_team', 'awayClub', 'away_club');
  return {
    id: pick('assignmentId', 'assignment_id', 'id', '_id'),
    matchId: pick('matchId', 'match_id'),
    requestId: pick('stats_request_id', 'request_id'),
    referenceId: pick('reference_id', 'referenceId'),
    kind, status, rawStatus,
    playerId, playerName: titleCase(pick('playerName', 'player_name')),
    position: positionCode(pick('matchPosition', 'match_position', 'position', 'player_position', 'mainPosition', 'main_position')),
    matchPositionSource: (['lineup', 'request', 'profile'].includes(pick('matchPositionSource', 'match_position_source')) ? pick('matchPositionSource', 'match_position_source') : 'profile') as Assignment['matchPositionSource'],
    lineupRole: (['starter', 'substitute'].includes(pick('lineupRole', 'lineup_role')) ? pick('lineupRole', 'lineup_role') : '') as Assignment['lineupRole'],
    registeredPosition: positionCode(pick('registeredPosition', 'registered_position')), registeredPositionDisplay: pick('registeredPositionDisplay', 'registered_position_display'),
    jerseyNumber: pick('jerseyNumber', 'jersey_number'), playerLevel: titleCase(pick('playerLevel', 'player_level', 'player_category')),
    represents: titleCase(pick('playerRepresents', 'player_represents')), heatmap: kind === 'player' ? flag(raw.heatmap ?? request.heatmap ?? request.requires_heatmap) : null,
    clubId: pick('clubId', 'club_id'), clubName: titleCase(pick('clubName', 'club_name', 'club')), clubRole: titleCase(pick('clubRole', 'club_role')),
    jerseyColor: pick('jerseyColor', 'jersey_color'), trackingType: titleCase(pick('trackingType', 'tracking_type', 'tracking_agreement')),
    homeTeam: titleCase(homeTeam), awayTeam: titleCase(awayTeam), homeScore: score(raw.homeScore ?? request.home_score), awayScore: score(raw.awayScore ?? request.away_score),
    matchDate, matchTime, matchType: titleCase(pick('matchType', 'match_type')), competition: titleCase(pick('competition')),
    category: titleCase(pick('matchCategory', 'match_category', 'category')),
    venue: titleCase(pick('venueStadium', 'venue', 'venue_name', 'stadium')), venueAddress: pick('venueAddress', 'venue_address', 'stadiumAddress'),
    venueLga: titleCase(pick('venueLGA', 'venue_lga')), venueState: titleCase(pick('venueState', 'venue_state')), venueCountry: titleCase(pick('venueCountry', 'venue_country')),
    contactPhone: pick('contactPhone', 'contact_phone'), requestedBy: pick('requested_by_name', 'requestedBy'),
    requestedByType: titleCase(pick('requested_by_type', 'requester_type') || kind), supervisorId: pick('supervisorId', 'assigned_supervisor_id'),
    approvalMode: pick('approvalMode', 'approval_mode'), assignedAt: pick('assignedDate', 'assigned_at', 'created_at'), acceptedAt: pick('acceptedAt', 'accepted_at'),
    completedAt: pick('completedAt', 'completed_at'), notes: pick('assignmentNotes', 'assignment_notes', 'notes'), requestNotes: pick('requestNotes', 'request_notes', 'requestAdditionalNotes'),
    notTrackedReason: pick('notTrackedReason', 'not_tracked_reason'), rejectionReason: pick('rejectionReason', 'rejection_reason'), source: pick('source'),
    raw,
  };
}

/** What the card is about: the player, or the fixture for a whole-match assignment. */
export const assignmentTitle = (a: Assignment): string =>
  a.kind === 'player' ? a.playerName || 'Unnamed player' : a.clubName && a.source !== 'match_centre' ? a.clubName : `${a.homeTeam || 'Home'} vs ${a.awayTeam || 'Away'}`;
export const fixtureLabel = (a: Assignment): string => `${a.homeTeam || 'Home'} vs ${a.awayTeam || 'Away'}`;
/** Assignments of one fixture share this key (the match id, or teams + date for older records). */
export const fixtureKey = (a: Assignment): string => a.matchId || `${a.homeTeam}|${a.awayTeam}|${a.matchDate}`.toLowerCase();

export const isOpen = (a: Assignment): boolean => OPEN.includes(a.status);
export const isTrackable = (a: Assignment): boolean => a.status === 'accepted' || a.status === 'in_progress' || a.status === 'rejected';

export interface TrackingWindow { open: boolean; message: string; opensAt: Date | null; }
/** Tracking opens 30 minutes before kickoff on match day and closes 5 hours after kickoff. */
export function trackingWindow(a: Assignment, now = new Date()): TrackingWindow {
  const kickoff = kickoffOf(a.matchDate, a.matchTime);
  if (!kickoff || !a.matchTime) return { open: false, message: 'The match date and kickoff time are not set for this assignment.', opensAt: null };
  const opensAt = new Date(kickoff.getTime() - 30 * 60000);
  const closesAt = new Date(kickoff.getTime() + 5 * 3600000);
  if (now < opensAt) {
    const minutes = Math.ceil((opensAt.getTime() - now.getTime()) / 60000);
    const wait = minutes >= 1440 ? `${Math.floor(minutes / 1440)} day(s)` : minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
    return { open: false, message: `Tracking opens 30 minutes before kickoff (in ${wait}).`, opensAt };
  }
  if (now > closesAt) return { open: false, message: 'The tracking window for this match closed 5 hours after kickoff.', opensAt };
  return { open: true, message: '', opensAt };
}

export interface AssignmentCounts { total: number; awaiting: number; accepted: number; done: number; }
export const countAssignments = (list: Assignment[]): AssignmentCounts => ({
  total: list.length,
  awaiting: list.filter((a) => a.status === 'assigned').length,
  accepted: list.filter((a) => isTrackable(a)).length,
  done: list.filter((a) => a.status === 'completed' || a.status === 'pending_approval').length,
});
