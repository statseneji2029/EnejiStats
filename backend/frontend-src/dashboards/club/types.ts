/**
 * EnejiStats Club Dashboard — TypeScript contracts.
 *
 * Every interface mirrors a response produced by the FastAPI backend
 * (backend/app/club_dashboard_routes.py, matchday_lineup_routes.py, auth.py,
 * pricing_module.py). MongoDB documents are schemaless, so each record keeps
 * an index signature for fields the backend may add.
 */

export type Dict<T = any> = Record<string, T>;

export interface AuthUser extends Dict {
  role: string;
  user_id?: string;
  club_id?: string;
  _id?: string;
}

export interface ManagementPerson { position: string; name: string; }

export interface YouTubeVideo extends Dict {
  youtube_id?: string;
  id?: string;
  title?: string;
  url?: string;
}

export interface ClubPhoto extends Dict {
  id: string;
  url: string;
  name?: string;
  size?: number;
  added_at?: string;
}

export interface Club extends Dict {
  _id?: string;
  club_id?: string;
  user_id?: string;
  club_name?: string;
  name?: string;
  club_nickname?: string;
  nickname?: string;
  club_level?: string;
  club_category?: string;
  country?: string;
  state?: string;
  lga?: string;
  city?: string;
  founded?: string | number;
  founded_year?: string | number;
  stadium?: string;
  home_ground?: string;
  league?: string;
  division?: string;
  is_registered?: boolean;
  cac_number?: string;
  website?: string;
  email?: string;
  club_email?: string;
  phone?: string;
  club_phone?: string;
  whatsapp?: string;
  bio?: string;
  jersey_color?: string;
  is_verified?: boolean;
  photo_url?: string;
  badge_url?: string;
  logo?: string;
  photo?: string;
  management?: ManagementPerson[];
  youtube_videos?: YouTubeVideo[];
  media_photos?: ClubPhoto[];
}

export interface TokenWallet extends Dict {
  balance: number;
  locked: number;
  available?: number;
  expiry_date?: string;
  stats_request_costs?: Dict<number>;
}

export interface TokenPackage extends Dict {
  tokens: number;
  price?: number;
  amount?: number;
  bonus?: string | null;
  label?: string;
}

export interface Transaction extends Dict {
  _id?: string;
  id?: string;
  reference?: string;
  type?: string;
  description?: string;
  amount?: number | string;
  tokens?: number | string;
  locked?: number | string;
  status?: string;
  date?: string;
  created_at?: string;
}

/** GET /club/{uid}/content-manager-contracts → contracts[] */
export interface ContentManagerAgreement {
  contract_id: string; manager_name: string; title: string; start_date: string; end_date: string; responsibilities: string; message: string;
  status: 'Pending' | 'Active' | 'Declined' | 'Withdrawn' | 'Terminated' | 'Expired'; verification_code?: string; termination_reason?: string; starts_later?: boolean;
}

export interface ClubNotification extends Dict {
  _id?: string;
  id?: string;
  type?: string;
  title?: string;
  message?: string;
  body?: string;
  read?: boolean;
  created_at?: string;
  timestamp?: string;
  match_id?: string;
  action_url?: string;
  reference_id?: string;
}

export interface Achievement extends Dict { title?: string; name?: string; year?: string | number; }

export interface Competition extends Dict {
  _id?: string;
  id?: string;
  title?: string;
  name?: string;
  description?: string;
  organizer?: string;
  date?: string;
  location?: string;
  eligibility?: string;
  deadline?: string;
}

export interface MatchRecord extends Dict {
  _id?: string;
  id?: string;
  match_id?: string;
  home_team?: string;
  away_team?: string;
  home_score?: number | string | null;
  away_score?: number | string | null;
  date?: string;
  match_date?: string;
  competition?: string;
  result?: string;
}

export interface SquadPlayerStats extends Dict<any> {
  matches_played?: number;
  matches_started?: number;
  minutes_played?: number;
  goals?: number;
  assists?: number;
  average_rating?: number | null;
  last_match_date?: string;
  recent_matches?: Dict[];
}

export interface SquadPlayer extends Dict {
  player_id: string;
  full_name?: string;
  name?: string;
  first_name?: string;
  last_name?: string;
  position?: string;
  secondary_positions?: string[];
  position_group?: string;
  jersey_number?: string | number;
  photo_url?: string;
  nationality?: string;
  date_of_birth?: string;
  dob_visible?: boolean;
  age?: number | null;
  /** Sent for every player; the only age information when the player hides their date of birth. */
  age_range?: string;
  height?: string | number;
  weight?: string | number;
  preferred_foot?: string;
  player_level?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  is_verified?: boolean;
  status?: string;
  availability?: string;
  has_agent?: boolean;
  agent_name?: string;
  joined_at?: string;
  source?: string;
  stats?: SquadPlayerStats;
  stats_available?: boolean;
}

export interface MatchRequests { sent: Dict[]; received: Dict[]; }

export interface Country extends Dict { code: string; name: string; }

export interface SupportTicket extends Dict { ticket_id: string; reason?: string; status?: string; created_at?: string; updated_at?: string; last_message?: string; }
export interface SupportMessage extends Dict { id: string; text: string; sender: 'me' | 'support'; sender_name?: string; created_at?: string; }

export interface ClubProfileUpdate {
  bio?: string;
  club_nickname?: string;
  phone?: string;
  whatsapp?: string;
  club_email?: string;
  website?: string;
  jersey_color?: string;
}

export type ToastType = 'info' | 'success' | 'error' | 'warning';
export type ToastFn = (message: string, type?: ToastType, durationMs?: number) => void;

export type TabId = 'profile' | 'stats' | 'squad' | 'match-centre' | 'tokens' | 'media' | 'notifications' | 'account';
export type PaymentKind = 'TOKEN_PURCHASE' | 'SUBSCRIPTION';
/** Views of the Match Centre tab, also accepted as ?view= in the address. */
export type MatchCentreView = 'stats-tracking' | 'match-requests' | 'matchday-lineup' | 'competitions';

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
