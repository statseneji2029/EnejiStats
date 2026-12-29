/** EnejiStats DCO Dashboard — types for the real FastAPI payloads this dashboard reads and writes. */
export type Dict = Record<string, any>;

export interface BootstrapContext { dashboard: string; apiBase: string; loginUrl: string; brandLogo: string; }
export type ToastType = 'info' | 'success' | 'error' | 'warning';
export type ToastFn = (message: string, type?: ToastType, durationMs?: number) => void;

export type TabId = 'overview' | 'assignments' | 'tracker' | 'registration' | 'finance' | 'account' | 'notifications' | 'support';

export interface AuthUser extends Dict { role: string; user_id?: string; dco_id?: string; _id?: string; }

/** GET /api/dco/user-info */
export interface DcoUser extends Dict {
  dco_id?: string; user_id?: string; _id?: string; full_name?: string; email?: string; phone?: string;
  state?: string; lga?: string; country?: string; bio?: string; languages?: string[] | string;
  photo?: string; profileImage?: string; avatar?: string; is_available?: boolean; tier?: string | number;
  approval_status?: string; supervisor_id?: string;
}

export type Side = 'home' | 'away';
export type AssignmentStatus = 'assigned' | 'accepted' | 'in_progress' | 'pending_approval' | 'completed' | 'declined' | 'rejected' | 'cancelled' | 'expired';

/** One row of GET /api/dco/assignments, normalised by assignments/logic.ts. */
export interface Assignment {
  id: string;
  matchId: string;
  requestId: string;
  referenceId: string;
  kind: 'player' | 'club';
  status: AssignmentStatus;
  rawStatus: string;
  playerId: string; playerName: string;
  /** The position for this match: the club's lineup first, then the request, then the registered primary. */
  position: string; matchPositionSource: 'lineup' | 'request' | 'profile'; lineupRole: 'starter' | 'substitute' | '';
  registeredPosition: string; registeredPositionDisplay: string;
  jerseyNumber: string; playerLevel: string; represents: string;
  heatmap: boolean | null;
  clubId: string; clubName: string; clubRole: string; jerseyColor: string; trackingType: string;
  homeTeam: string; awayTeam: string; homeScore: number | null; awayScore: number | null;
  matchDate: string; matchTime: string; matchType: string; competition: string; category: string;
  venue: string; venueAddress: string; venueLga: string; venueState: string; venueCountry: string;
  contactPhone: string; requestedBy: string; requestedByType: string; supervisorId: string; approvalMode: string;
  assignedAt: string; acceptedAt: string; completedAt: string; notes: string; requestNotes: string;
  notTrackedReason: string; rejectionReason: string; source: string;
  /** Scheduled kick-off in milliseconds, or null when the date or time is not set. */
  kickoffAt: number | null;
  /** Latest moment the officer may accept or decline, in milliseconds. */
  respondBy: number | null;
  /** The officer's last location check against the venue, when one was recorded. */
  atVenue: boolean; venueCheckedAt: string;
  raw: Dict;
}

export interface LineupPlayer { player_id: string; player_name: string; jersey_number: string; /** The lineup slot (LCB, RM, ST …); empty for a substitute. */ position: string; registered_position?: string; out_of_position?: boolean; role: 'starter' | 'substitute'; }
export interface TeamLineup {
  side: Side; club_id: string; club_name: string; formation: string; captain_id: string; goalkeeper_id: string;
  revision: number; submitted_at?: string; starters: LineupPlayer[]; substitutes: LineupPlayer[]; complete: boolean;
}
export type Lineups = Partial<Record<Side, TeamLineup>>;

export interface MatchFacts {
  home_team: string; away_team: string; home_club_id: string; away_club_id: string; match_date: string; match_time: string;
  venue: string; competition: string; category: string; country: string; status?: string;
}

/** GET /api/dco/assignments/{id}/tracking-context */
export interface TrackingContext {
  assignment_id: string; match_id: string; entity_type: 'club' | 'player'; match: MatchFacts; lineups: Lineups;
  lineups_complete: Record<Side, boolean>; individually_tracked_player_ids: string[]; live: Dict | null;
  /** Scheduled kick-off as the server reads it (UTC, ISO). The match clock cannot start before it. */
  kickoff_at?: string | null;
}

/** A club-tracker event exactly as the submit route validates it (_normalise_club_tracking). */
export interface ClubEvent {
  id: string; team: Side; teamName: string; key: string; metricLabel: string;
  outcome: string | null; outcomeLabel: string; type: string | null; typeLabel: string;
  player_id: string | null; player_name: string | null;
  player_on_id?: string | null; player_on_name?: string | null; player_off_id?: string | null; player_off_name?: string | null;
  period: 1 | 2; periodSeconds: number; matchTime: number; absoluteMatchTime: number; matchClock: string; recordedAt: string;
}
export interface PossessionSwitch { team: Side; period: 1 | 2; periodSeconds: number; matchTime: number; absoluteMatchTime: number; timestamp: string; }

/** A player-tracker event exactly as the submit route validates it (_normalise_events). */
export interface PlayerEvent {
  eventId: string; clientEventId: string; metric: string; type: string; valueType: string; subKey: string; outcome: string | null;
  clock: { period: 1 | 2; elapsedSeconds: number }; location: { x: number; y: number } | null; multiplier: number;
  recordedAt: string; heatmapRequired: boolean; heatmapRecorded: boolean; attributes: Dict; derivedContributions: Record<string, number>;
  /** The position the player was in when the action happened. */
  position?: string;
  metadata?: Dict;
}
/** One spell in a position. `matchSeconds` is on the 90-minute scale (second half starts at 45:00). */
export interface PositionSpell { position: string; period: 1 | 2; matchSeconds: number; }
export interface TrackedPlayer {
  assignmentId: string; playerId: string; name: string; club: string; team: Side;
  /** Where the player is now. */
  position: string;
  /** Where the player started (lineup slot, or the position at the moment a substitute came on). */
  mainPosition: string;
  registeredPosition: string; positionSource: 'lineup' | 'request' | 'profile'; lineupRole: 'starter' | 'substitute' | '';
  /** Every spell in order; empty until a substitute comes on. */
  positionLog: PositionSpell[];
  jerseyNumber: string; category: string; level: string; requiresHeatmap: boolean; attackingDirection: 'left-to-right' | 'right-to-left';
  events: PlayerEvent[]; participation: [number, number]; onField: boolean;
}

export interface ClockState { period: 1 | 2; seconds: number; running: boolean; phase: 'pre' | 'first_half' | 'half_time' | 'second_half' | 'full_time'; firstHalfSeconds: number; }

/** One achievement row of the bio update (POST /api/dco/update-bio). */
export interface BioAchievement { id?: string; title: string; year: string; category: string; organizer: string; description?: string; }
/** GET /api/dco/bio-update/quote */
export interface BioQuote {
  target_type: 'player' | 'club'; target_id: string; name: string; level: string; bio: string; achievements: BioAchievement[]; bio_updated_at?: string | null;
  cost: number; balance: number; sufficient: boolean; limits: { bio_min: number; bio_max: number; achievements_max: number; achievement_title_max: number };
}

export interface DcoNotification extends Dict { _id?: string; id?: string; title?: string; message?: string; type?: string; read?: boolean; created_at?: string; match_id?: string; action_url?: string; }
export interface TokenPackage extends Dict { key: string; label: string; price: number; tokens: number; bonus_tokens: number; total_tokens: number; }
export interface SupportTicket extends Dict { _id?: string; ticket_id?: string; reason?: string; message?: string; status?: string; created_at?: string; }
export interface SupportMessage extends Dict { sender?: string; message?: string; text?: string; created_at?: string; }
export interface Submission extends Dict {
  _id: string; status: string; submitted_at: string; entity_type: 'club' | 'player'; tracking_type?: string; player_name?: string; club_name?: string;
  home_team?: string; away_team?: string; home_score?: number | null; away_score?: number | null; event_count?: number; reason?: string; rejection_reason?: string;
}
