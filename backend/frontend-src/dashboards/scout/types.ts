/** Shapes used by the scout dashboard (backend/app/scout_dashboard_routes.py). */
export type Dict = Record<string, any>;
export interface BootstrapContext { dashboard: string; apiBase: string; loginUrl: string; brandLogo: string; }
export type ToastType = 'success' | 'error' | 'warning' | 'info';
export type ToastFn = (message: string, type?: ToastType, duration?: number) => void;
export type PaymentKind = 'TOKEN_PURCHASE' | 'SUBSCRIPTION';

/** A player record reduced to the fields the cards, comparison and reports show. */
export interface ScoutPlayer {
  id: string; name: string; photo: string; position: string; positionGroup: string; otherPositions: string[]; club: string; level: string;
  nationality: string; country: string; state: string; lga: string; age: number | null; dob: string; gender: string;
  /** True when the player hides their date of birth; only `ageRange` is known then. */
  ageHidden: boolean; ageRange: string;
  height: string; weight: string; foot: string; verified: boolean; hasAgent: boolean; bio: string;
}
export interface ScoutClub {
  id: string; name: string; nickname: string; logo: string; category: string; country: string; state: string; lga: string; city: string;
  founded: string; league: string; status: string; verified: boolean; address: string; bio: string;
}
export interface WatchEntry { entryId: string; addedAt: string; player: ScoutPlayer; }
export interface Page<T> { rows: T[]; total: number; page: number; pages: number; }
export interface StatsSummary { matches: number; score: number; ratedMatches?: number; stats: Record<string, number>; }
export interface ScoutReport {
  id: string; type: string; title: string; notes: string; createdAt: string; playerId: string; clubId: string;
  compareIds: string[]; content: Dict; raw: Dict;
}
export interface Notice { id: string; title: string; message: string; type: string; read: boolean; createdAt: string; }
