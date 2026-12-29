/**
 * EnejiStats Content Manager Dashboard — TypeScript contracts.
 *
 * Every interface mirrors a response produced by the FastAPI backend
 * (backend/app/content_manager_dashboard_routes.py, auth.py, pricing_module.py).
 * MongoDB documents are schemaless, so each record keeps an index signature
 * for fields the backend may add.
 */

export type Dict<T = any> = Record<string, T>;

export type ToastType = 'info' | 'success' | 'error' | 'warning';
export type ToastFn = (message: string, type?: ToastType, durationMs?: number) => void;

export type TabId = 'overview' | 'portfolio' | 'discover' | 'matchcentre' | 'agreements' | 'social' | 'notifications';
export type MatchCentreView = 'player' | 'club' | 'linked' | 'history';

/** Server-injected context rendered by FastAPI into the thin HTML shell. */
export interface BootstrapContext {
  dashboard: string;
  apiBase: string;
  loginUrl: string;
  brandLogo: string;
}

export interface AuthUser extends Dict {
  role: string;
  sub_role?: string;
  user_id?: string;
  name?: string;
  email?: string;
}

export interface Manager extends Dict {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role?: string;
  avatar?: string;
}

/** GET /content-manager/players → players[] */
export interface ManagedPlayer extends Dict {
  player_id: string;
  user_id: string;
  name: string;
  photo_url: string;
  club: string;
  club_name: string;
  club_id: string;
  position: string;
  secondary_positions?: string[];
  /** Primary position, then the secondary ones in brackets: "LB (CM, RM)". */
  position_display?: string;
  position_category: string;
  playing_category: string;
  pricing_level: string;
  level: string;
  nationality: string;
  jersey_number: string;
  phone: string;
  is_verified: boolean;
  token_balance: number;
  token_locked: number;
  token_available: number;
  contract_id: string;
  contract_status: string;
  contract_start_date: string;
  contract_end_date: string;
}

/** GET /content-manager/stats/requests → requests[] (a stats_requests document plus display fields). */
export interface StatsRequest extends Dict {
  reference_id?: string;
  request_id?: string;
  match_id?: string;
  player_id?: string;
  player_name?: string;
  club_id?: string;
  club_name?: string;
  home_team?: string;
  away_team?: string;
  match_date?: string;
  match_time?: string;
  match_timezone?: string;
  status?: string;
  token_cost?: number;
  heatmap?: boolean;
  tracking_type?: string;
  request_kind: 'player' | 'club';
  submitted_by_manager: boolean;
  submitted_at?: string;
}

/** GET /content-manager/contracts → contracts[] */
export interface Contract extends Dict {
  contract_id: string;
  player_id: string;
  player_name?: string;
  player_photo?: string;
  player_club?: string;
  player_position?: string;
  title?: string;
  start_date?: string;
  end_date?: string;
  responsibilities?: string;
  message?: string;
  notes?: string;
  status: string;
  created_at?: string;
}

/** GET /content-manager/club-contracts → contracts[] */
export interface ClubContract {
  contract_id: string; club_id: string; club_name: string; club_logo: string; title: string; start_date: string; end_date: string;
  status: string; termination_reason?: string; starts_later?: boolean;
}
/** GET /content-manager/search-clubs → clubs[] */
export interface ClubOption {
  club_id: string; club_name: string; logo_url: string; category: string; state: string; country: string; agreement: 'none' | 'pending' | 'active' | 'taken';
}

export interface CmNotification extends Dict {
  _id?: string;
  id?: string;
  type?: string;
  title?: string;
  message?: string;
  read?: boolean;
  reference_id?: string;
  created_at?: string;
}

/** GET /content-manager/linked-matches → matches[] (one row per player per match). */
export interface LinkedMatch extends Dict {
  match_id: string;
  player_id: string;
  player_name: string;
  player_photo?: string;
  player_position?: string;
  player_club?: string;
  pricing_level?: string;
  club_id?: string;
  club_name?: string;
  match_date: string;
  match_time: string;
  match_timezone: string;
  home_team: string;
  away_team: string;
  player_represents: string;
  squad_role?: string;
  already_requested: boolean;
}

/** GET /content-manager/clubs → clubs[] */
export interface ManagedClub extends Dict {
  club_id: string;
  club_name: string;
  logo_url?: string;
  category?: string;
  jersey_color?: string;
  players: { player_id: string; name: string; position?: string; photo_url?: string; managed?: boolean }[];
}

/** GET /content-manager/search-players → players[] */
export interface DiscoverPlayer extends Dict {
  id: string;
  player_id: string;
  name: string;
  photoUrl?: string;
  club?: string;
  position?: string;
  secondary_positions?: string[];
  position_display?: string;
  position_category?: string;
  level?: string;
  nationality?: string;
  age?: number | null;
  stats?: Dict<number>;
  contractStatus: 'pending' | 'none';
  pendingProposalId?: string;
}

/** GET /content-manager/players/{id}/stats → matches[] */
export interface PlayerStatsMatch extends Dict {
  submission_id: string;
  status?: string;
  submitted_at?: string;
  match?: Dict;
  player?: Dict;
  stats?: Dict;
  performance_score?: number | string | null;
}

/** A fixture and the players to load into the player stats request form. */
export interface RequestIntent {
  nonce: number;
  playerIds: string[];
  /** A linked match, an upcoming fixture or nothing (blank form for the chosen players). */
  match?: Dict | null;
  message?: string;
}

export interface DashboardData {
  manager: Manager | null;
  players: ManagedPlayer[];
  requests: StatsRequest[];
  contracts: Contract[];
  notifications: CmNotification[];
  linkedMatches: LinkedMatch[];
  clubs: ManagedClub[];
}

export type DataScope = 'manager' | 'players' | 'requests' | 'contracts' | 'notifications' | 'linkedMatches' | 'clubs';
