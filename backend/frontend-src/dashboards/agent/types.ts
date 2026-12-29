/** Shapes returned by backend/app/agent_dashboard_routes.py and agent_discovery_routes.py. */
export type Dict = Record<string, any>;
export interface BootstrapContext { dashboard: string; apiBase: string; loginUrl: string; brandLogo: string; }
export type ToastType = 'success' | 'error' | 'warning' | 'info';
export type ToastFn = (message: string, type?: ToastType, duration?: number) => void;
export type PaymentKind = 'TOKEN_PURCHASE' | 'SUBSCRIPTION';

export type ContractStatus = 'active' | 'expiring_soon' | 'expired' | 'none' | string;

export interface PlayerStats {
  totalGoals: number; totalAssists: number; matchesPlayed: number; avgRating: number;
  avgPassAcc: number; totalTackles: number; totalInter: number; totalCS: number;
}

/** One player as the roster, the free-agent list and the discovery search return it. */
export interface AgentPlayer {
  id: string; name: string; position: string; positionCategory?: string | null; club: string | null;
  nationality: string | null; dob: string | null; age?: number | null; marketValue: number | null;
  /** Privacy Settings of the player, applied by the server: false hides the date of birth and exact age. */
  dob_visible?: boolean; age_range?: string | null;
  photoUrl: string | null; category: string | null; contractStatus: ContractStatus;
  contract: { startDate?: string | null; endDate?: string | null } | null;
  country?: string | null; state?: string | null; lga?: string | null; city?: string | null;
  height?: number | string | null; weight?: number | string | null; preferredFoot?: string | null; gender?: string | null;
  pendingProposalId?: string | null; stats?: PlayerStats | null;
}

export interface RosterSummary { total: number; active: number; expiringSoon: number; freeAgents: number; }

export interface AgentProfile {
  id: string; agentUid: string; name: string; email: string; phone?: string | null; whatsapp?: string | null;
  website?: string | null; nationality?: string | null; gender?: string | null; yearsExperience?: number | string | null;
  licenseNumber?: string | null; instagram?: string | null; linkedin?: string | null; languages: string[];
  operatingCountries: string[]; bio?: string | null; photoUrl?: string | null; isVerified: boolean; accountType: string;
  subscriptionStatus: string; trialEndDate?: string | null; professionalQualifications?: string | string[] | null;
  totalPlayersRepresented?: number | string | null;
}

export interface AgentReport { id: string; type: string; playerName: string; notes?: string | null; status: string; createdAt: string | null; }

export interface AgentContract {
  id: string; playerId: string; contractId?: string; playerName: string; club?: string | null;
  startDate?: string | null; endDate?: string | null; status: string; source: string;
  signedDate?: string | null; createdAt?: string | null; message?: string; agency?: string;
  contractDuration?: string; declinedReason?: string;
}

export interface Proposal {
  id: string; playerName: string; playerId: string; startDate?: string | null; endDate?: string | null;
  message?: string | null; status: string; createdAt?: string | null; signedDate?: string | null; verificationCode?: string | null;
}

export interface Subscription {
  id?: string; status: string; plan?: string | null; startDate?: string | null; endDate?: string | null;
  updatedAt?: string | null; grantedBy?: string | null; grantNote?: string | null; source: string;
}
export interface PaymentRow { plan?: string | null; amount: number; reference: string; status: string; createdAt?: string | null; }

export interface Notice { id: string; type: string; title?: string; message: string; isRead: boolean; createdAt: string | null; }

export interface DiscoveryMeta {
  continents: string[]; africa_regions: string[]; africa_region_codes: Record<string, string[]>;
  player_levels: string[]; position_categories: Record<string, string[]>; all_positions: string[];
}
export interface SearchResult { players: AgentPlayer[]; total: number; page: number; pageSize: number; hasMore: boolean; }
export interface Wallet { balance: number; locked: number; tokens: number; }
