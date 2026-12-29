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

/* ── The times that govern an assignment (the server applies the same ones) ── */
const MINUTE = 60_000, HOUR = 3_600_000;
/** An assignment must be accepted or declined at least this long before kick-off. */
export const RESPOND_BEFORE_MS = 2 * HOUR;
/** Work assigned inside those two hours can still be answered for this long, never past kick-off. */
export const LATE_RESPONSE_MS = 30 * MINUTE;
/** The officer is expected at the venue, and tracking opens, this long before kick-off. */
export const ARRIVE_BEFORE_MS = 30 * MINUTE;
/** Arrival can be confirmed by location from this long before kick-off. */
export const CHECK_IN_BEFORE_MS = 60 * MINUTE;
/** Statistics must be submitted within this long after kick-off. */
export const SUBMIT_AFTER_MS = 5 * HOUR;

const instant = (value: unknown): number | null => {
  const raw = text(value);
  if (!raw) return null;
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(raw) ? `${raw}Z` : raw);
  return Number.isFinite(ms) ? ms : null;
};
/** The last moment to accept or decline: two hours before kick-off, or 30 minutes after a late assignment. */
export function respondDeadline(kickoff: number | null, assignedAt: number | null): number | null {
  if (kickoff === null) return null;
  const normal = kickoff - RESPOND_BEFORE_MS;
  if (assignedAt === null || assignedAt <= normal - LATE_RESPONSE_MS) return normal;
  return Math.min(kickoff, Math.max(normal, assignedAt + LATE_RESPONSE_MS));
}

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
  const kickoffAt = instant(pick('kickoffAt', 'kickoff_at')) ?? (matchTime ? kickoffOf(matchDate, matchTime, pick('matchTimezone', 'match_timezone'))?.getTime() ?? null : null);
  const respondBy = instant(pick('respondBy', 'respond_by')) ?? respondDeadline(kickoffAt, instant(pick('assignedDate', 'assigned_at', 'created_at')));
  // An assignment that was not answered in time can no longer be accepted.
  if (status === 'assigned' && respondBy !== null && Date.now() >= respondBy) status = 'expired';
  const presence: Dict = raw.presence && typeof raw.presence === 'object' ? raw.presence : {};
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
    kickoffAt, respondBy, atVenue: presence.inside === true, venueCheckedAt: text(presence.at),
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
  if (a.kickoffAt === null) return { open: false, message: 'The match date and kickoff time are not set for this assignment.', opensAt: null };
  const opensAt = new Date(a.kickoffAt - ARRIVE_BEFORE_MS);
  const closesAt = new Date(a.kickoffAt + SUBMIT_AFTER_MS);
  if (now < opensAt) {
    const minutes = Math.ceil((opensAt.getTime() - now.getTime()) / 60000);
    const wait = minutes >= 1440 ? `${Math.floor(minutes / 1440)} day(s)` : minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
    return { open: false, message: `Tracking opens 30 minutes before kickoff (in ${wait}).`, opensAt };
  }
  if (now > closesAt) return { open: false, message: 'The tracking window for this match closed 5 hours after kickoff.', opensAt };
  return { open: true, message: '', opensAt };
}

/**
 * The one thing the officer has to do next for an assignment, and the time left to do it.
 * Exactly one stage is current at a time, in the order the work happens:
 *   respond  → accept or decline, up to two hours before kick-off;
 *   arrive   → be at the venue 30 minutes before kick-off (confirmed by a location check-in);
 *   kickoff  → mount the work on the tracker and wait for kick-off;
 *   submit   → submit the statistics within five hours of kick-off.
 */
export type StageKey = 'respond' | 'arrive' | 'kickoff' | 'submit';
export interface AssignmentStage {
  key: StageKey; at: number; icon: string;
  /** Words before the countdown, and what replaces it when the time is up. */
  label: string; doneLabel: string;
  /** Heading and explanation shown when the countdown is tapped or hovered. */
  title: string; detail: string;
  /** Where the header's time-limit list takes the officer. */
  tab: 'assignments' | 'tracker';
}
export function assignmentStage(a: Assignment, mounted = false, now = Date.now()): AssignmentStage | null {
  const kickoff = a.kickoffAt;
  if (kickoff === null) return null;
  const what = a.kind === 'club' ? 'the match' : a.playerName || 'the player';
  if (a.status === 'assigned') {
    if (a.respondBy === null || now >= a.respondBy) return null;
    return {
      key: 'respond', at: a.respondBy, icon: 'fa-reply', label: 'Respond within', doneLabel: 'Response time has passed', tab: 'assignments',
      title: 'Accept or decline this assignment',
      detail: 'Answer at least 2 hours before kick-off. After that the assignment expires and the work goes to another officer.',
    };
  }
  if (!isTrackable(a)) return null;
  const arriveBy = kickoff - ARRIVE_BEFORE_MS;
  if (now < arriveBy && !a.atVenue) {
    return {
      key: 'arrive', at: arriveBy, icon: 'fa-location-dot', label: 'Be at the venue in', doneLabel: 'You should be at the venue', tab: 'assignments',
      title: `Get to ${a.venue || 'the venue'}`,
      detail: 'Be at the ground with location switched on at least 30 minutes before kick-off. From 1 hour before kick-off you can check in here to confirm you have arrived.',
    };
  }
  if (now < kickoff) {
    return {
      key: 'kickoff', at: kickoff, icon: 'fa-play', label: mounted ? 'Kick-off in' : a.kind === 'club' ? 'Open the tracker within' : 'Mount the player within', doneLabel: 'Kick-off time', tab: now >= arriveBy ? 'tracker' : 'assignments',
      title: mounted ? 'Ready for kick-off' : `Mount ${what} on the tracker`,
      detail: mounted
        ? 'The tracker is mounted. Confirm the position and starting status; the match clock unlocks at the scheduled kick-off.'
        : `${a.atVenue ? 'Your arrival is confirmed. ' : ''}${now >= arriveBy ? 'Tracking is open: mount' : 'Tracking opens 30 minutes before kick-off: then mount'} ${what} and confirm the position before the match starts.`,
    };
  }
  if (now < kickoff + SUBMIT_AFTER_MS) {
    const corrections = a.status === 'rejected';
    return {
      key: 'submit', at: kickoff + SUBMIT_AFTER_MS, icon: 'fa-flag-checkered', label: corrections ? 'Send corrections within' : 'Submit the stats within', doneLabel: 'Tracking window closed', tab: 'tracker',
      title: corrections ? 'Correct and resubmit the statistics' : 'Track and submit the statistics',
      detail: 'The tracking window closes 5 hours after kick-off. Statistics cannot be submitted after that.',
    };
  }
  return null;
}
/** Arrival can be confirmed from one hour before kick-off until the match is under way. */
export const canCheckIn = (a: Assignment, now = Date.now()): boolean =>
  isTrackable(a) && a.kickoffAt !== null && !a.atVenue && now >= a.kickoffAt - CHECK_IN_BEFORE_MS && now < a.kickoffAt + SUBMIT_AFTER_MS;

export interface AssignmentCounts { total: number; awaiting: number; accepted: number; done: number; }
export const countAssignments = (list: Assignment[]): AssignmentCounts => ({
  total: list.length,
  awaiting: list.filter((a) => a.status === 'assigned').length,
  accepted: list.filter((a) => isTrackable(a)).length,
  done: list.filter((a) => a.status === 'completed' || a.status === 'pending_approval').length,
});
