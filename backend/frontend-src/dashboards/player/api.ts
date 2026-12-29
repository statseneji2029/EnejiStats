/**
 * EnejiStats Player Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to.
 * Nothing here invents a route: each path below exists in backend/app
 * (player_dashboard_routes.py, auth.py, pricing_module.py, public_routes.py,
 * club_dashboard_routes.py, match_centre_routes.py).
 */
import type {
  DeletionState,
  AuthUser, BootstrapContext, Competition, CompetitionApplication, ContactCard, ContentManagerContract,
  ContractsResponse, Dict, MatchRecord, Player, PlayerNotification, PlayerSettingsPayload,
  StatsRequest, StatsDues, StatsSummaryResponse, TokenPackage, TokenWallet, Transaction, Achievement, ClubHistoryEntry,
} from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'player',
  apiBase: '/api',
  loginUrl: '/login',
  brandLogo: '/static/images/eneji-stats-branding.png',
  ...(typeof window !== 'undefined' ? window.__ENEJI_BOOTSTRAP__ : undefined),
};

const TOKEN_KEY = 'enejistats_token';
/** Keys written by the sign-in page. Only these are cleared on sign-out. */
const SESSION_KEYS = [
  'enejistats_token', 'enejistats_role', 'enejistats_user_id', 'enejistats_name',
  'enejistats_avatar', 'enejistats_remember', 'token', 'auth_token', 'user', 'currentUser',
];
const DEFAULT_TIMEOUT_MS = 20000;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface ApiOptions extends RequestInit {
  /** Abort the request after this many milliseconds (default 20s, off for uploads). */
  timeoutMs?: number;
}

const readToken = (): string | null => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
/** The stored session token, for the live-update socket (lib/live.ts). */
export const readSessionToken = readToken;

const errorMessage = (payload: unknown, status: number): string => {
  const body = (payload ?? {}) as Dict;
  const detail = body.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail)) {
    const joined = detail.map((item) => (item as Dict)?.msg).filter(Boolean).join('; ');
    if (joined) return joined;
  }
  if (detail && typeof detail === 'object' && typeof (detail as Dict).message === 'string') return (detail as Dict).message as string;
  if (typeof body.message === 'string' && body.message) return body.message;
  return `Request failed (HTTP ${status})`;
};

/** Combine the caller's AbortSignal with a timeout without relying on AbortSignal.any. */
const withTimeout = (signal: AbortSignal | null | undefined, timeoutMs: number) => {
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = timeoutMs > 0
    ? window.setTimeout(() => controller.abort(new DOMException('The request timed out.', 'TimeoutError')), timeoutMs)
    : 0;
  return {
    signal: controller.signal,
    done: () => { if (timer) window.clearTimeout(timer); signal?.removeEventListener('abort', onAbort); },
  };
};

/**
 * Call a FastAPI endpoint. `endpoint` is relative to the API base
 * (e.g. `/player/ENJ-1/profile`); pass a full `/api/...` path to bypass the base.
 */
export async function apiCall<T = any>(endpoint: string, opts: ApiOptions = {}): Promise<T> {
  const { timeoutMs, headers: extraHeaders, signal, ...rest } = opts;
  const isForm = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  const token = readToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(isForm ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((extraHeaders as Record<string, string> | undefined) ?? {}),
  };
  const url = endpoint.startsWith('/api/') ? endpoint : `${bootstrap.apiBase}${endpoint}`;
  const guard = withTimeout(signal, timeoutMs ?? (isForm ? 0 : DEFAULT_TIMEOUT_MS));
  try {
    const response = await fetch(url, { credentials: 'include', cache: 'no-store', ...rest, headers, signal: guard.signal });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new ApiError(errorMessage(payload, response.status), response.status);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } finally {
    guard.done();
  }
}

export const isAbortError = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError');

export const isAuthError = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

export const jsonBody = (method: string, data: unknown): ApiOptions => ({ method, body: JSON.stringify(data) });

/** Remove the sign-in session from this browser and leave the player's other local data alone. */
export function clearSession(): void {
  for (const store of [localStorage, sessionStorage]) {
    try { SESSION_KEYS.forEach((key) => store.removeItem(key)); } catch { /* storage unavailable */ }
  }
}

export function redirectToLogin(): void {
  clearSession();
  window.location.replace(bootstrap.loginUrl);
}

const enc = encodeURIComponent;
const player = (uid: string) => `/player/${enc(uid)}`;

/* ── Authentication ─────────────────────────────────────────── */
export const authApi = {
  me: (signal?: AbortSignal) => apiCall<AuthUser>('/auth/me', { signal }),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
};

/* ── Player dashboard (player_dashboard_routes.py) ──────────── */
export const playerApi = {
  profile: (uid: string, signal?: AbortSignal) => apiCall<Player & { player?: Player }>(`${player(uid)}/profile`, { signal }),
  updateProfile: (uid: string, form: FormData) => apiCall<{ success: boolean; player?: Player; photo_uploaded?: boolean | null; message?: string }>(`${player(uid)}/profile`, { method: 'PATCH', body: form }),
  updateSettings: (uid: string, settings: PlayerSettingsPayload) => apiCall<{ success: boolean; message?: string }>(`${player(uid)}/settings`, jsonBody('PATCH', settings)),
  changePassword: (uid: string, current_password: string, new_password: string) => apiCall<Dict>(`${player(uid)}/change-password`, jsonBody('POST', { current_password, new_password })),
  deletionRequest: (uid: string, signal?: AbortSignal) => apiCall<DeletionState>(`${player(uid)}/account-deletion`, { signal }),
  requestDeletion: (uid: string, reason: string) => apiCall<DeletionState>(`${player(uid)}/account-deletion`, jsonBody('POST', { reason })),
  withdrawDeletion: (uid: string) => apiCall<DeletionState>(`${player(uid)}/account-deletion`, { method: 'DELETE' }),

  statsSummary: (uid: string, signal?: AbortSignal) => apiCall<StatsSummaryResponse>(`${player(uid)}/stats/summary`, { signal }),
  matches: (uid: string, signal?: AbortSignal) => apiCall<{ matches?: MatchRecord[]; match_data?: MatchRecord[] } | MatchRecord[]>(`${player(uid)}/matches`, { signal }),
  upcomingFixtures: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${player(uid)}/upcoming-fixtures`, { signal }),
  matchdaySelections: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${player(uid)}/matchday-selections`, { signal }),

  tokens: (uid: string, signal?: AbortSignal) => apiCall<TokenWallet>(`${player(uid)}/tokens`, { signal }),
  transactions: (uid: string, signal?: AbortSignal) => apiCall<{ transactions?: Transaction[] }>(`${player(uid)}/transactions`, { signal }),
  topupInitiateUrl: (uid: string) => `${player(uid)}/tokens/topup`,
  topupVerifyUrl: (uid: string) => `${player(uid)}/tokens/verify`,

  notifications: (uid: string, signal?: AbortSignal) => apiCall<{ notifications?: PlayerNotification[] }>(`${player(uid)}/notifications`, { signal }),
  markNotificationRead: (uid: string, id: string) => apiCall<Dict>(`${player(uid)}/notifications/${enc(id)}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: (uid: string) => apiCall<Dict>(`${player(uid)}/notifications/read-all`, { method: 'PATCH' }),
  deleteNotification: (uid: string, id: string) => apiCall<Dict>(`${player(uid)}/notifications/${enc(id)}`, { method: 'DELETE' }),

  contracts: (uid: string, signal?: AbortSignal) => apiCall<ContractsResponse>(`${player(uid)}/contracts`, { signal }),
  respondContract: (uid: string, request_id: string, action: 'accept' | 'decline', code: string) =>
    apiCall<{ success?: boolean; detail?: string; contract?: Dict }>(`${player(uid)}/contracts/respond`, jsonBody('POST', { request_id, action, code })),
  contentManagerContracts: (uid: string, signal?: AbortSignal) => apiCall<{ contracts?: ContentManagerContract[] }>(`${player(uid)}/content-manager-contracts`, { signal }),
  respondContentManagerContract: (uid: string, contract_id: string, action: 'accept' | 'decline', code: string) =>
    apiCall<{ message?: string }>(`${player(uid)}/content-manager-contracts/respond`, jsonBody('POST', { contract_id, action, code })),
  terminateContentManagerContract: (uid: string, contractId: string, reason: string) =>
    apiCall<{ message?: string }>(`${player(uid)}/content-manager-contracts/${enc(contractId)}/terminate`, jsonBody('POST', { reason })),

  achievements: (uid: string, signal?: AbortSignal) => apiCall<{ achievements?: Achievement[] } | Achievement[]>(`${player(uid)}/achievements`, { signal }),
  contactCard: (uid: string, signal?: AbortSignal) => apiCall<ContactCard & { contact_card?: ContactCard }>(`${player(uid)}/contact-card`, { signal }),
  clubHistory: (uid: string, signal?: AbortSignal) => apiCall<{ club_history?: ClubHistoryEntry[] }>(`${player(uid)}/club-history`, { signal }),

  statsRequests: (uid: string, signal?: AbortSignal) => apiCall<{ requests?: StatsRequest[]; stats_requests?: StatsRequest[] }>(`${player(uid)}/stats/requests`, { signal }),
  statsDues: (uid: string, signal?: AbortSignal) => apiCall<StatsDues>(`${player(uid)}/stats/dues`, { signal }),
  payStatsDue: (uid: string, referenceId: string) => apiCall<{ success: boolean; tokens: number }>(`${player(uid)}/stats/dues/${enc(referenceId)}/pay`, { method: 'POST' }),
  submitStatsRequest: (uid: string, payload: Dict) => apiCall<Dict>(`${player(uid)}/stats/requests`, jsonBody('POST', payload)),
  cancelStatsRequest: (uid: string, refId: string) => apiCall<{ refunded?: number }>(`${player(uid)}/stats/requests/${enc(refId)}`, { method: 'DELETE' }),

  competitionApplications: (uid: string, signal?: AbortSignal) => apiCall<{ competition_ids?: string[] }>(`${player(uid)}/competitions/applications`, { signal }),
  applyToCompetition: (uid: string, competitionId: string, payload: CompetitionApplication) =>
    apiCall<{ success: boolean; already_applied?: boolean; message?: string }>(`${player(uid)}/competitions/${enc(competitionId)}/apply`, jsonBody('POST', payload)),

  addYouTubeVideo: (uid: string, url: string, title: string) => apiCall<{ success: boolean; youtube_id?: string }>(`${player(uid)}/media/youtube`, jsonBody('POST', { url, title })),
  deleteYouTubeVideo: (uid: string, youtubeId: string) => apiCall<{ success: boolean }>(`${player(uid)}/media/youtube/${enc(youtubeId)}`, { method: 'DELETE' }),
};

/* ── Platform catalogue & pricing ───────────────────────────── */
export const platformApi = {
  competitions: (signal?: AbortSignal) => apiCall<{ competitions?: Competition[] } | Competition[]>('/competitions', { signal }),
  tokenCosts: (signal?: AbortSignal) => apiCall<{ packages?: TokenPackage[]; costs?: Dict }>('/token/costs', { signal }),
  playerStatsQuote: (level: string, heatmap: boolean) =>
    apiCall<Dict>(`/public/pricing/player-stats-quote?${new URLSearchParams({ level, heatmap: String(heatmap) })}`),
};

/* ── Canonical directory (clubs, venues, locations) ─────────── */
const directoryCache = new Map<string, Promise<any>>();
const directoryGet = async <T = any>(path: string): Promise<T> => {
  const cached = directoryCache.get(path);
  if (cached) return cached as Promise<T>;
  const promise = apiCall<T>(path);
  directoryCache.set(path, promise);
  try { return await promise; } catch (error) { directoryCache.delete(path); throw error; }
};
const query = (params: Dict<string | number>) => new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();

export const directoryApi = {
  countries: () => directoryGet('/public/countries'),
  regions: (code: string) => directoryGet(`/public/countries/${enc(String(code || '').toUpperCase())}/regions`),
  subregions: (code: string, region: string) => directoryGet(`/public/countries/${enc(String(code || '').toUpperCase())}/regions/${enc(region)}/subregions`),
  venues: (params: Dict<string | number>) => directoryGet(`/public/venues?${query(params)}`),
  clubs: (params: Dict<string | number>) => directoryGet(`/public/clubs?${query(params)}`),
};
