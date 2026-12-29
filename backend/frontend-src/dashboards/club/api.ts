/**
 * EnejiStats Club Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to.
 * Nothing here invents a route: each path below exists in backend/app
 * (club_dashboard_routes.py, matchday_lineup_routes.py, auth.py,
 * pricing_module.py, match_centre_routes.py, main.py).
 */
import type {
  DeletionState,
  Achievement, AuthUser, BootstrapContext, Club, ClubNotification, ClubPhoto, ClubProfileUpdate, Competition, ContentManagerAgreement, Dict,
  ManagementPerson, MatchRecord, SquadPlayer, SupportMessage, SupportTicket, TokenPackage, TokenWallet, Transaction,
} from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'club',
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
  /** Parsed error body, when the server sent one (used by the match-request flow). */
  data: Dict;
  constructor(message: string, status: number, data: Dict = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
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
 * (e.g. `/club/ES-PC-1/profile`); pass a full `/api/...` path to bypass the base.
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
      // The session ended (another device signed out, or it expired): nothing here can succeed any more.
      if (response.status === 401 && !endpoint.startsWith('/auth/')) redirectToLogin();
      throw new ApiError(errorMessage(payload, response.status), response.status, (payload ?? {}) as Dict);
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

/** Remove the sign-in session from this browser and leave the club's other local data alone. */
export function clearSession(): void {
  for (const store of [localStorage, sessionStorage]) {
    try { SESSION_KEYS.forEach((key) => store.removeItem(key)); } catch { /* storage unavailable */ }
  }
}

let leaving = false;
export function redirectToLogin(): void {
  if (leaving) return;
  leaving = true;
  clearSession();
  window.location.replace(bootstrap.loginUrl);
}

const enc = encodeURIComponent;
const club = (uid: string) => `/club/${enc(uid)}`;

/* ── Authentication ─────────────────────────────────────────── */
export const authApi = {
  me: (signal?: AbortSignal) => apiCall<AuthUser>('/auth/me', { signal }),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
};

/* ── Club dashboard (club_dashboard_routes.py) ──────────────── */
export const clubApi = {
  profile: (uid: string, signal?: AbortSignal) => apiCall<Club>(`${club(uid)}/profile`, { signal }),
  updateProfile: (uid: string, changes: ClubProfileUpdate) => apiCall<{ ok: boolean; club?: Club }>(`${club(uid)}/profile`, jsonBody('PATCH', changes)),
  uploadBadge: (uid: string, file: File) => { const form = new FormData(); form.append('photo', file); return apiCall<{ ok: boolean; photo_url?: string }>(`${club(uid)}/logo`, { method: 'POST', body: form }); },
  saveManagement: (uid: string, management: ManagementPerson[]) => apiCall<{ ok: boolean }>(`${club(uid)}/management`, jsonBody('PUT', { management })),
  changePassword: (uid: string, old_password: string, new_password: string) => apiCall<Dict>(`${club(uid)}/change-password`, jsonBody('POST', { old_password, new_password })),
  deletionRequest: (uid: string, signal?: AbortSignal) => apiCall<DeletionState>(`${club(uid)}/account-deletion`, { signal }),
  requestDeletion: (uid: string, reason: string) => apiCall<DeletionState>(`${club(uid)}/account-deletion`, jsonBody('POST', { reason })),
  withdrawDeletion: (uid: string) => apiCall<DeletionState>(`${club(uid)}/account-deletion`, { method: 'DELETE' }),

  statsSummary: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${club(uid)}/stats/summary`, { signal }),
  matches: (uid: string, signal?: AbortSignal) => apiCall<{ matches?: MatchRecord[] } | MatchRecord[]>(`${club(uid)}/matches?limit=1000&page=1`, { signal }),
  upcomingFixtures: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${club(uid)}/upcoming-fixtures`, { signal }),
  squad: (uid: string, signal?: AbortSignal) => apiCall<{ squad?: SquadPlayer[] } | SquadPlayer[]>(`${club(uid)}/squad`, { signal, timeoutMs: 45000 }),
  achievements: (uid: string, signal?: AbortSignal) => apiCall<Achievement[] | { achievements?: Achievement[] }>(`${club(uid)}/achievements`, { signal }),

  tokens: (uid: string, signal?: AbortSignal) => apiCall<TokenWallet>(`${club(uid)}/tokens`, { signal }),
  transactions: (uid: string, signal?: AbortSignal) => apiCall<{ transactions?: Transaction[] } | Transaction[]>(`${club(uid)}/transactions`, { signal }),

  notifications: (uid: string, signal?: AbortSignal) => apiCall<ClubNotification[] | { notifications?: ClubNotification[] }>(`${club(uid)}/notifications`, { signal }),
  markNotificationRead: (uid: string, id: string) => apiCall<Dict>(`${club(uid)}/notifications/${enc(id)}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: (uid: string) => apiCall<Dict>(`${club(uid)}/notifications/read-all`, { method: 'PATCH' }),
  deleteNotification: (uid: string, id: string) => apiCall<Dict>(`${club(uid)}/notifications/${enc(id)}`, { method: 'DELETE' }),

  contentManagers: (uid: string, signal?: AbortSignal) => apiCall<{ contracts: ContentManagerAgreement[] }>(`${club(uid)}/content-manager-contracts`, { signal }),
  answerContentManager: (uid: string, contract_id: string, action: 'accept' | 'decline', code: string) => apiCall<Dict>(`${club(uid)}/content-manager-contracts/respond`, jsonBody('POST', { contract_id, action, code })),
  endContentManager: (uid: string, contractId: string, reason: string) => apiCall<Dict>(`${club(uid)}/content-manager-contracts/${enc(contractId)}/terminate`, jsonBody('POST', { reason })),

  statsRequests: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${club(uid)}/stats-requests`, { signal }),
  matchRequestsSent: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${club(uid)}/match-requests/sent`, { signal }),
  matchRequestsReceived: (uid: string, signal?: AbortSignal) => apiCall<Dict>(`${club(uid)}/match-requests/received`, { signal }),

  addYouTubeVideo: (uid: string, url: string, title: string) => apiCall<{ ok: boolean; youtube_id?: string; video?: Dict }>(`${club(uid)}/media/youtube`, jsonBody('POST', { url, title })),
  deleteYouTubeVideo: (uid: string, youtubeId: string) => apiCall<{ ok: boolean }>(`${club(uid)}/media/youtube/${enc(youtubeId)}`, { method: 'DELETE' }),
  addPhoto: (uid: string, file: File) => { const form = new FormData(); form.append('photo', file); return apiCall<{ ok: boolean; photo: ClubPhoto }>(`${club(uid)}/media/photos`, { method: 'POST', body: form }); },
  deletePhoto: (uid: string, photoId: string) => apiCall<{ ok: boolean }>(`${club(uid)}/media/photos/${enc(photoId)}`, { method: 'DELETE' }),
};

/* ── Support (club_dashboard_routes.py) ─────────────────────── */
export const supportApi = {
  tickets: (signal?: AbortSignal) => apiCall<{ tickets?: SupportTicket[] }>('/support/tickets', { signal }),
  open: (reason: string) => apiCall<{ ok: boolean; ticket_id: string }>('/support/tickets', jsonBody('POST', { reason })),
  messages: (ticketId: string, signal?: AbortSignal) => apiCall<{ ticket?: SupportTicket; messages?: SupportMessage[] }>(`/support/chat/${enc(ticketId)}`, { signal }),
  send: (ticketId: string, text: string) => apiCall<{ ok: boolean }>(`/support/chat/${enc(ticketId)}`, jsonBody('POST', { text })),
};

/* ── Platform catalogue & pricing ───────────────────────────── */
export const platformApi = {
  competitions: (signal?: AbortSignal) => apiCall<{ competitions?: Competition[] } | Competition[]>('/competitions', { signal }),
  tokenCosts: (signal?: AbortSignal) => apiCall<{ packages?: TokenPackage[]; costs?: Dict }>('/token/costs', { signal }),
  countries: (signal?: AbortSignal) => apiCall<Dict>('/public/countries', { signal }),
};
