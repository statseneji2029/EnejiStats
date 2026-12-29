/**
 * EnejiStats Content Manager Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to.
 * Nothing here invents a route: each path below exists in backend/app
 * (content_manager_dashboard_routes.py, auth.py, pricing_module.py and the
 * public directory routes in main.py / public_routes.py).
 */
import type {
  AuthUser, BootstrapContext, ClubContract, ClubOption, CmNotification, Contract, Dict, DiscoverPlayer, LinkedMatch, ManagedClub,
  ManagedPlayer, Manager, PlayerStatsMatch, StatsRequest,
} from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'content-manager',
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
  /** The structured `detail` of a FastAPI error, when the server sent one. */
  detail: Dict | null;
  constructor(message: string, status: number, detail: Dict | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export interface ApiOptions extends RequestInit {
  /** Abort the request after this many milliseconds (default 20s). */
  timeoutMs?: number;
}

const readToken = (): string | null => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};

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
 * (e.g. `/content-manager/players`); pass a full `/api/...` path to bypass the base.
 */
export async function apiCall<T = any>(endpoint: string, opts: ApiOptions = {}): Promise<T> {
  const { timeoutMs, headers: extraHeaders, signal, ...rest } = opts;
  const token = readToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((extraHeaders as Record<string, string> | undefined) ?? {}),
  };
  const url = endpoint.startsWith('/api/') ? endpoint : `${bootstrap.apiBase}${endpoint}`;
  const guard = withTimeout(signal, timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: 'include', cache: 'no-store', ...rest, headers, signal: guard.signal });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      const detail = payload && typeof payload.detail === 'object' && !Array.isArray(payload.detail) ? payload.detail as Dict : null;
      throw new ApiError(errorMessage(payload, response.status), response.status, detail);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } finally {
    guard.done();
  }
}

export const isAuthError = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

export const jsonBody = (method: string, data: unknown): ApiOptions => ({ method, body: JSON.stringify(data) });

/** Remove the sign-in session from this browser and leave other local data alone. */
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
const cm = '/content-manager';

/* ── Authentication (auth.py) ───────────────────────────────── */
export const authApi = {
  me: (signal?: AbortSignal) => apiCall<AuthUser>('/auth/me', { signal }),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
};

/* ── Content manager dashboard (content_manager_dashboard_routes.py) ── */
export const cmApi = {
  me: (signal?: AbortSignal) => apiCall<{ manager: Manager; portfolio_count: number }>(`${cm}/me`, { signal }),
  players: (signal?: AbortSignal) => apiCall<{ players: ManagedPlayer[] }>(`${cm}/players`, { signal }),
  playerStats: (playerId: string, limit = 50, signal?: AbortSignal) =>
    apiCall<{ player: Dict; matches: PlayerStatsMatch[] }>(`${cm}/players/${enc(playerId)}/stats?limit=${limit}`, { signal }),

  searchPlayers: (params: URLSearchParams, signal?: AbortSignal) =>
    apiCall<{ players: DiscoverPlayer[]; total: number; page: number; pageSize: number; hasMore: boolean }>(`${cm}/search-players?${params}`, { signal, timeoutMs: 45000 }),

  contracts: (signal?: AbortSignal) => apiCall<{ contracts: Contract[] }>(`${cm}/contracts`, { signal }),
  createContract: (payload: Dict) => apiCall<{ contract: Contract; message?: string }>(`${cm}/contracts`, jsonBody('POST', payload)),
  terminateContract: (contractId: string, reason: string) =>
    apiCall<{ contract: Contract }>(`${cm}/contracts/${enc(contractId)}/terminate`, jsonBody('POST', { reason })),

  searchClubs: (q: string, signal?: AbortSignal) => apiCall<{ clubs: ClubOption[] }>(`${cm}/search-clubs?q=${enc(q)}`, { signal }),
  clubContracts: (signal?: AbortSignal) => apiCall<{ contracts: ClubContract[] }>(`${cm}/club-contracts`, { signal }),
  createClubContract: (payload: Dict) => apiCall<{ contract: ClubContract }>(`${cm}/club-contracts`, jsonBody('POST', payload)),
  terminateClubContract: (contractId: string, reason: string) => apiCall<Dict>(`${cm}/club-contracts/${enc(contractId)}/terminate`, jsonBody('POST', { reason })),

  notifications: (signal?: AbortSignal) => apiCall<{ notifications: CmNotification[] }>(`${cm}/notifications`, { signal }),
  markNotificationRead: (id: string) => apiCall<Dict>(`${cm}/notifications/${enc(id)}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () => apiCall<Dict>(`${cm}/notifications/read-all`, { method: 'PATCH' }),

  linkedMatches: (signal?: AbortSignal) => apiCall<{ matches: LinkedMatch[] }>(`${cm}/linked-matches`, { signal, timeoutMs: 45000 }),

  statsRequests: (signal?: AbortSignal) => apiCall<{ requests: StatsRequest[] }>(`${cm}/stats/requests`, { signal }),
  /** One fixture for one or more managed players; each request is created by the player stats-request channel. */
  submitPlayerRequests: (payload: Dict) => apiCall<Dict>(`${cm}/stats/requests/bulk`, { ...jsonBody('POST', payload), timeoutMs: 60000 }),
  cancelRequest: (refId: string) => apiCall<{ refunded: number; request_kind: string }>(`${cm}/stats/requests/${enc(refId)}`, { method: 'DELETE' }),

  clubs: (signal?: AbortSignal) => apiCall<{ clubs: ManagedClub[] }>(`${cm}/clubs`, { signal }),
  clubMatches: (clubId: string, signal?: AbortSignal) =>
    apiCall<{ matches: Dict[]; window?: { min_hours: number; max_hours: number } }>(`${cm}/clubs/${enc(clubId)}/stats-request-matches`, { signal }),
  clubQuote: (clubId: string, params: URLSearchParams, signal?: AbortSignal) => apiCall<Dict>(`${cm}/clubs/${enc(clubId)}/tracking-quote?${params}`, { signal }),
  /** A club request, created by the club stats-request channel. */
  submitClubRequest: (clubId: string, payload: Dict) => apiCall<Dict>(`${cm}/clubs/${enc(clubId)}/stats-request`, { ...jsonBody('POST', payload), timeoutMs: 60000 }),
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
