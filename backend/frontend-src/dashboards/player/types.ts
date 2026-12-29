/**
 * EnejiStats Player Dashboard — TypeScript contracts.
 *
 * Every interface mirrors a response produced by the FastAPI backend
 * (backend/app/player_dashboard_routes.py, auth.py, pricing_module.py,
 * club_dashboard_routes.py). MongoDB documents are schemaless, so each
 * record keeps an index signature for fields the backend may add.
 */

export type Dict<T = unknown> = Record<string, T>;

export type StatBlock = Dict<number | string | Dict<number> | null | undefined>;

export interface AuthUser extends Dict {
  role: string;
  user_id?: string;
  player_id?: string;
  _id?: string;
}

export interface Achievement extends Dict {
  id: string;
  title: string;
  description: string;
  category: string;
  date: string | number | null;
  icon: string;
  organizer?: string;
}

export interface YouTubeVideo extends Dict {
  youtube_id?: string;
  video_id?: string;
  id?: string;
  title?: string;
  url?: string;
}

export interface Player extends Dict {
  _id?: string;
  user_id?: string;
  player_id?: string;
  first_name?: string;
  firstName?: string;
  middle_name?: string;
  middleName?: string;
  last_name?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  instagram?: string;
  twitter?: string;
  dob?: string;
  dob_visible?: boolean;
  gender?: string;
  nationality?: string;
  height?: number | string;
  weight?: number | string;
  preferred_position?: string;
  preferredPosition?: string;
  secondary_positions?: string[];
  secondaryPositions?: string[];
  preferred_foot?: string;
  dominant_foot?: string;
  dominantFoot?: string;
  playing_category?: string;
  category?: string;
  player_level?: string;
  playerLevel?: string;
  current_club?: string;
  club?: string;
  bio?: string;
  is_verified?: boolean;
  photo_url?: string;
  photo?: string;
  profile_image?: string;
  profileImage?: string;
  youtube_videos?: YouTubeVideo[];
  notif_email_contract?: boolean;
  notif_email_token?: boolean;
  notif_inapp_stats?: boolean;
}

export interface TokenWallet extends Dict {
  balance: number;
  locked: number;
  available?: number;
}

export interface TokenPackage extends Dict {
  tokens: number;
  price?: number;
  amount?: number;
  bonus?: string;
}

export interface Transaction extends Dict {
  _id?: string;
  id?: string;
  reference?: string;
  type?: string;
  description?: string;
  amount?: number | string;
  locked?: number | string;
  status?: string;
  date?: string;
  created_at?: string;
  timestamp?: string;
  transaction_date?: string;
}

export interface PlayerNotification extends Dict {
  _id?: string;
  id?: string;
  type?: string;
  title?: string;
  name?: string;
  message?: string;
  body?: string;
  description?: string;
  organizer?: string;
  date?: string;
  read?: boolean;
  created_at?: string;
  timestamp?: string;
  match_id?: string;
  action_payload?: Dict;
  payload?: Dict;
}

export interface AgentContract extends Dict {
  request_id?: string;
  _id?: string;
  agent_name?: string;
  agentName?: string;
  agency?: string;
  agencyName?: string;
  start_date?: string;
  end_date?: string;
  signed_date?: string;
  status?: string;
  is_verified?: boolean;
  message?: string;
  verification_code?: string;
  created_at?: string;
}

/** Statistics a supervisor had tracked, locked until the player pays (GET /player/{uid}/stats/dues). */
export interface StatsDue {
  reference_id: string; match_id: string; home_team: string; away_team: string; match_date: string; status: 'submitted' | 'owed';
  tokens: number; level: string; heatmap: boolean; supervisor_name: string; short_by: number;
}
export interface StatsDues { dues: StatsDue[]; available: number; auto_charge: boolean; }

export interface ContentManagerContract extends Dict {
  contract_id: string;
  manager_name?: string;
  title?: string;
  responsibilities?: string;
  start_date?: string;
  end_date?: string;
  status?: string;
  verification_code?: string;
}

export interface ContractsResponse {
  active_contract: AgentContract | null;
  contract_requests: AgentContract[];
  contract_history: AgentContract[];
}

export interface ContactCard extends Dict {
  type?: 'direct' | 'agent' | 'club' | string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  name?: string;
  agent_name?: string;
  agency?: string;
  club_name?: string;
}

export interface ClubHistoryEntry extends Dict {
  _id?: string;
  club?: string;
  club_name?: string;
  country?: string;
  from?: string | number;
  to?: string | number;
  logo?: string;
  initials?: string;
  color?: string;
}

export interface Competition extends Dict {
  _id?: string;
  id?: string;
  title?: string;
  name?: string;
  description?: string;
  message?: string;
  organizer?: string;
  date?: string;
  location?: string;
  prize?: string;
  eligibility?: string;
  how_to_register?: string;
}

export interface MatchRecord extends Dict {
  _id?: string;
  id?: string;
  home_team?: string;
  away_team?: string;
  home_score?: number | string | null;
  away_score?: number | string | null;
  date?: string;
  match_date?: string;
  competition?: string;
  result?: string;
  minutes_played?: number;
  performance_score?: number;
  stats?: StatBlock;
  goals?: number;
  assists?: number;
  goal_breakdown?: { header?: number; shot?: number; penalty?: number } | null;
}

export interface StatsSummary extends Dict {
  matchesPlayed?: number;
  matchesStarted?: number;
  averageRating?: number | null;
  passCompletion?: string;
}

export interface StatsSummaryResponse extends Dict {
  summary?: StatsSummary;
  seasonStats?: StatBlock;
  season_stats?: StatBlock;
  matchData?: MatchRecord[];
  match_data?: MatchRecord[];
  matches?: MatchRecord[];
}

export interface StatsRequest extends Dict {
  _id?: string;
  reference_id?: string;
  request_id?: string;
  home_team?: string;
  homeTeam?: string;
  away_team?: string;
  awayTeam?: string;
  match_date?: string;
  date?: string;
  status?: string;
  token_cost?: number;
  submitted_by_role?: string;
  manager_id?: string;
}

export interface NotificationSettings {
  email_contract: boolean;
  email_token: boolean;
  inapp_stats: boolean;
}

export interface PlayerSettingsPayload {
  dob_visible: boolean;
  notif_email_contract: boolean;
  notif_email_token: boolean;
  notif_inapp_stats: boolean;
}

export interface CompetitionApplication {
  competition_id: string;
  competition_title: string;
  player_id: string;
  player_name: string;
  player_category?: string;
  player_position?: string;
  player_club?: string;
  player_phone?: string;
  player_email?: string;
  player_dob?: string;
  player_height?: string;
  player_nationality?: string;
  message?: string;
  applied_at: string;
}

export type ToastType = 'info' | 'success' | 'error' | 'warning';
export type ToastFn = (message: string, type?: ToastType, durationMs?: number) => void;

export type TabId = 'profile' | 'stats' | 'matchcentre' | 'career' | 'subscription' | 'notifications' | 'account';
export type PaymentKind = 'TOKEN_PURCHASE' | 'SUBSCRIPTION';

/** Server-injected context rendered by FastAPI into the thin HTML shell. */
export interface BootstrapContext {
  dashboard: string;
  apiBase: string;
  loginUrl: string;
  brandLogo: string;
}

/** A player's / club's request to have the account deleted (account_deletion.py). */
export interface DeletionRequest { request_id: string; status: 'pending' | 'approved' | 'declined' | 'withdrawn' | string; reason: string; requested_at?: string | null; decided_at?: string | null; admin_note?: string; }
export interface DeletionState { request: DeletionRequest | null; message?: string; }
