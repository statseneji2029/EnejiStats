/** Shapes returned by backend/app/supervisor_dashboard_routes.py and supervisor_ops.py. */
export type Dict = Record<string, any>;
export interface BootstrapContext { dashboard: string; apiBase: string; loginUrl: string; brandLogo: string; }

export type TabId = 'overview' | 'live' | 'matches' | 'team' | 'review' | 'earnings' | 'messages' | 'account';
export type Topic = 'notification' | 'monitoring' | 'assignments' | 'matches' | 'reviews' | 'earnings' | 'messages' | 'team';

export type PresenceState = 'online' | 'idle' | 'offline';
export interface Presence { state: PresenceState; last_seen: string | null; screen: string; assignment_id: string; }

export interface Officer {
  id: string; name: string; email?: string; phone?: string; whatsapp?: string; photo?: string;
  country?: string; state?: string; lga?: string; city?: string; tier?: string; available?: boolean; active?: boolean;
}

export type WorkStatus = 'awaiting_officer' | 'assigned' | 'accepted' | 'in_progress' | 'pending_approval'
  | 'returned' | 'completed' | 'declined' | 'cancelled' | 'expired';

export interface WorkRow {
  key: string; source: 'assignment' | 'request' | 'legacy' | string; assignment_id: string; reference: string;
  match_id: string; home_team: string; away_team: string; match_date: string; match_time: string; match_timezone: string;
  kickoff: string | null; competition: string; match_type: string; venue: string; venue_address: string; venue_city: string;
  venue_lga: string; venue_state: string; venue_country: string; venue_type: string; venue_capacity: string;
  kind: 'player' | 'team'; player_id: string; player_name: string; position: string; jersey_number: string; player_level: string;
  club_name: string; club_role: string; jersey_color: string; heatmap: boolean; tracking_type: string;
  dco_id: string; dco_name: string; status: WorkStatus; raw_status: string;
  requested_by: string; requested_by_type: string; contact_phone: string; notes: string; decline_reason: string;
  not_tracked_reason: string; submission_id: string; assigned_at: string | null; accepted_at: string | null; submitted_at: string | null;
  home_score: number | null; away_score: number | null; assigned_by_me: boolean; can_withdraw: boolean; can_send: boolean;
}

export type CheckState = 'pass' | 'warn' | 'fail' | 'na';
export interface Check { key: string; label: string; state: CheckState; detail: string; }
export interface Gps { state: 'on_site' | 'off_site' | 'none'; distance_m: number | null; accuracy_m: number | null; on_site_s: number; at: string | null; venue: string; }
export interface FeedItem { minute: number | string | null; label: string; detail: string; who: string; team: string; }
export interface LiveFeed {
  status: string; period: number; minute: number; elapsed_seconds: number; running: boolean; clock_synced_at: string | null;
  home_score: number; away_score: number; events: number; updated_at: string | null; own: boolean; source: string;
}
export interface ControlCard {
  key: string; officer: Officer; presence: Presence; status: WorkStatus;
  /** The earliest time by which the officer must accept or decline work on this match. */
  respond_by?: string | null;
  match: { match_id: string; home_team: string; away_team: string; match_date: string; match_time: string; kickoff: string | null; venue: string; venue_state: string; venue_country: string; competition: string };
  assignments: { assignment_id: string; kind: 'player' | 'team'; player_name: string; position: string; jersey_number: string; club_name: string; status: WorkStatus; heatmap: boolean }[];
  live: LiveFeed | null;
  draft: { updated_at: string | null; events: number; tracking_type: string } | null;
  gps: Gps; lineups: { home: boolean; away: boolean }; checks: Check[]; feed: FeedItem[];
}
export interface Alert { level: 'fail' | 'warn'; title: string; detail: string; dco_id: string; match_id: string; view: 'live' | 'matches'; }
export interface ControlRoom {
  server_time: string; cards: ControlCard[]; standby: (Officer & { presence: Presence })[]; alerts: Alert[];
  thresholds: { online_seconds: number; idle_seconds: number; stale_seconds: number; venue_radius_m: number };
}

export interface MatchCard {
  match_id: string; home_team: string; away_team: string; match_date: string; match_time: string; kickoff: string | null;
  venue: string; venue_state: string; venue_lga: string; venue_country: string; competition: string; status: string; tracking: string;
  coverage?: { officers: number; standby: number; players: number; team_covered: boolean; waiting: number; lineups: number };
}
export interface MatchPlayer {
  player_id: string; name: string; position: string; jersey_number: string; club: string; side: 'home' | 'away' | ''; lineup: string; level?: string;
  requested: boolean; request_status: string; dco_id: string; dco_name: string; assignment_status: string; blocked: string; assignable: boolean;
}
export interface MatchOfficer extends Officer {
  in_team: boolean; presence: Presence | null; eligible: boolean; reason: string; recruited: boolean; standby: boolean; players: number; team: boolean;
}
export interface LineupInfo { club_name: string; formation: string; starters: number; substitutes: number; }
export interface MatchDetail {
  match: MatchCard; closed: string; lineups: { home: LineupInfo | null; away: LineupInfo | null };
  players: MatchPlayer[]; officers: MatchOfficer[];
  recruitments: { dco_id: string; standby: boolean; mine: boolean }[];
  assignments: WorkRow[];
  team_request: { waiting: boolean; exists: boolean; covered_by: string; available: boolean };
  limits: { players_per_officer: number; officers_per_match: number };
  give_stats: GiveStatsInfo;
}
/** One player per match may be tracked without a stats request; the player pays before seeing the statistics. */
export interface GiveStatsInfo {
  limit: number; closed: string;
  used: { player_name: string; status: string; tokens: number; heatmap: boolean } | null;
  candidates: {
    player_id: string; name: string; jersey_number: string; position: string; side: string; club: string; lineup: string; level: string;
    tokens: number; tokens_with_heatmap: number; blocked: string;
  }[];
}

export interface SubmissionPlayer { player_id: string; name: string; position: string; jersey_number: string; club: string; level: string; minutes: number | null; metrics: Record<string, number>; }
export interface Submission {
  id: string; status: string; kind: 'player' | 'team' | 'not_tracked'; dco_id: string; dco_name: string;
  match_id: string; home_team: string; away_team: string; match_date: string; match_time: string; venue: string;
  venue_address: string; venue_state: string; venue_lga: string; venue_country: string; competition: string;
  home_score: number | null; away_score: number | null; submitted_at: string | null; reviewed_at: string | null;
  supervisor_notes: string; reason: string; event_count: number; minutes_after_kickoff: number | null;
  players: SubmissionPlayer[]; gps: { status: string; summary: string };
  team_totals?: Dict; timeline?: FeedItem[];
}

export interface TeamOfficer extends Officer {
  presence: Presence | null; open: number; completed: number; declined: number; submissions: number; approved: number; returned: number;
  approval_rate: number | null; last_submission: string | null; next: WorkRow | null;
}

export interface Quality { submissions: number; approved: number; returned: number; pending: number; approval_rate: number | null; average_review_hours: number | null; oldest_pending: string | null; }
export interface Overview {
  server_time: string;
  counts: { team: number; team_limit: number; online: number; matches_today: number; live: number; open: number; waiting_officer: number; unaccepted: number };
  quality: Quality; alerts: Alert[]; upcoming: MatchCard[];
}

export interface Earnings {
  total_earned: number; paid_amount: number; requested_amount: number; available_amount: number; tier: number;
  rates: Record<string, number>; approved_count: number;
  activities: { match: string; dco_name: string; units: number; category: string; amount: number; date: string | null }[];
}
export interface Payout { _id?: string; id?: string; amount: number; reference: string; status: string; bank_name?: string; account_number?: string; account_name?: string; created_at?: string; processed_at?: string; rejection_reason?: string; admin_note?: string; }

export interface Notice { _id?: string; id?: string; title?: string; message?: string; type?: string; read: boolean; created_at?: string; data?: Dict; match_id?: string; }
export interface ChatThread { thread_id: string; dco_id: string; name: string; presence: Presence | null; last_message: string; last_at: string | null; unread: number; }
export interface ChatMessage { id: string; sender: 'supervisor' | 'dco' | string; message: string; read: boolean; created_at: string | null; }
export interface SupportTicket { ticket_id: string; reason?: string; status?: string; updated_at?: string; created_at?: string; last_message?: string; }

export type ToastType = 'success' | 'error' | 'warning' | 'info';
export type ToastFn = (message: string, type?: ToastType, duration?: number) => void;
