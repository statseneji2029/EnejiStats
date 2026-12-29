/**
 * EnejiStats DCO Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to.
 * Nothing here invents a route: each path below exists in backend/app
 * (dco_dashboard_routes.py, stats_tracker_routes.py, live_match_service.py,
 * matchday_lineup_routes.py, auth.py, location_module.py, main.py).
 */
import type {
  AuthUser, BioAchievement, BioQuote, BootstrapContext, DcoNotification, DcoUser, Dict, Submission, SupportMessage, SupportTicket, TokenPackage, TrackingContext,
} from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'dco',
  apiBase: '/api',
  loginUrl: '/login',
  brandLogo: '/static/images/eneji-stats-branding.png',
  ...(typeof window !== 'undefined' ? window.__ENEJI_BOOTSTRAP__ : undefined),
};

const TOKEN_KEY = 'enejistats_token';
/** Keys written by the sign-in page. Only these are cleared on sign-out. */
const SESSION_KEYS = [
  'enejistats_token', 'enejistats_role', 'enejistats_user_id', 'enejistats_name',
  'enejistats_avatar', 'enejistats_remember', 'token', 'auth_token', 'user', 'currentUser', 'dco_token',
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
  try { return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('dco_token'); } catch { return null; }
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

/** Remove the sign-in session from this browser and leave the officer's other local data alone. */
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

const dco = (id: string) => `/dco/${enc(id)}`;
const query = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') search.set(key, String(value)); });
  const text = search.toString();
  return text ? `?${text}` : '';
};
const form = (fields: Record<string, string | Blob | undefined | null>) => {
  const data = new FormData();
  Object.entries(fields).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') data.append(key, value); });
  return data;
};
export const readSessionToken = readToken;

/* ── Authentication (auth.py) ───────────────────────────────── */
export const authApi = {
  me: (signal?: AbortSignal) => apiCall<AuthUser>('/auth/me', { signal }),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
  changePassword: (current_password: string, new_password: string) => apiCall<Dict>('/auth/change-password', jsonBody('POST', { current_password, new_password })),
  checkEmail: (email: string, signal?: AbortSignal) => apiCall<Dict>(`/auth/check-email${query({ email })}`, { signal }),
  register: (data: FormData) => apiCall<Dict>('/auth/register', { method: 'POST', body: data }),
};

/* ── Profile & overview (dco_dashboard_routes.py, stats_tracker_routes.py) ── */
export const profileApi = {
  user: (signal?: AbortSignal) => apiCall<DcoUser>('/dco/user-info', { signal }),
  metrics: (signal?: AbortSignal) => apiCall<Dict>('/dco/metrics', { signal }),
  registrationStats: (signal?: AbortSignal) => apiCall<Dict>('/dco/registration-stats', { signal }),
  update: (fields: { full_name?: string; phone?: string; state?: string; lga?: string; languages?: string; bio?: string; photo?: File | null }) =>
    apiCall<Dict>('/dco/update-profile', { method: 'POST', body: form(fields) }),
  subscription: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${dco(id)}/subscription`, { signal }),
  subscriptionHistory: (id: string, signal?: AbortSignal) => apiCall<Dict[]>(`${dco(id)}/subscription/history`, { signal }),
  availability: (available: boolean) => apiCall<{ success: boolean; is_available: boolean }>('/dco/update-availability', { method: 'POST', body: form({ available: String(available) }) }),
};

/* ── Assignments & tracker (stats_tracker_routes.py, live_match_service.py) ── */
export const trackerApi = {
  assignments: (signal?: AbortSignal) => apiCall<{ assignments: Dict[] }>('/dco/assignments', { signal }),
  accept: (assignmentId: string) => apiCall<Dict>('/dco/accept-assignment', jsonBody('POST', { assignment_id: assignmentId })),
  decline: (assignmentId: string, reason: string) => apiCall<Dict>('/dco/decline-assignment', jsonBody('POST', { assignment_id: assignmentId, reason })),
  context: (assignmentId: string, signal?: AbortSignal) => apiCall<TrackingContext>(`/dco/assignments/${enc(assignmentId)}/tracking-context`, { signal }),
  draft: (id: string, assignmentId: string, signal?: AbortSignal) => apiCall<{ draft: Dict | null }>(`${dco(id)}/widget/draft${query({ assignment_id: assignmentId })}`, { signal }),
  saveDraft: (id: string, payload: Dict) => apiCall<Dict>(`${dco(id)}/widget/save-draft`, jsonBody('POST', payload)),
  /** `submissionId` makes a retried submit safe: the server stores one record per id. */
  submit: (id: string, payload: Dict, submissionId: string) => apiCall<Dict>(`${dco(id)}/widget/submit`, { ...jsonBody('POST', payload), headers: { 'X-Widget-Submission-Id': submissionId }, timeoutMs: 45000 }),
  live: (id: string, payload: Dict) => apiCall<Dict>(`${dco(id)}/widget/live`, { ...jsonBody('POST', payload), timeoutMs: 10000 }),
  presence: (id: string, payload: Dict) => apiCall<Dict>(`${dco(id)}/presence`, jsonBody('POST', payload)),
  heartbeat: (id: string, data: { screen: string; assignment_id: string }) => apiCall<Dict>(`${dco(id)}/liveness/heartbeat`, jsonBody('POST', data)),
  stopHeartbeat: (id: string) => apiCall<Dict>(`${dco(id)}/liveness/heartbeat`, { method: 'DELETE' }),
};

/* ── Registration (auth.py, location_module.py, main.py) ────── */
export const registrationApi = {
  countries: (signal?: AbortSignal) => apiCall<Dict>('/public/countries', { signal }),
  regions: (countryCode: string, signal?: AbortSignal) => apiCall<{ regions: string[]; region_label?: string }>(`/public/countries/${enc(countryCode)}/regions`, { signal }),
  subregions: (countryCode: string, region: string, signal?: AbortSignal) => apiCall<{ subregions: string[]; subregion_label?: string }>(`/public/countries/${enc(countryCode)}/regions/${enc(region)}/subregions`, { signal }),
  positions: (signal?: AbortSignal) => apiCall<Dict>('/config/positions', { signal }),
  playerLevels: (signal?: AbortSignal) => apiCall<Dict>('/config/player-levels', { signal }),
  clubLevels: (signal?: AbortSignal) => apiCall<Dict>('/config/club-levels', { signal }),
  clubs: (q: string, signal?: AbortSignal) => apiCall<Dict>(`/public/clubs${query({ q, limit: 12 })}`, { signal }),
  venues: (params: { q?: string; country?: string; state?: string }, signal?: AbortSignal) => apiCall<Dict>(`/public/venues${query(params)}`, { signal }),
  myVenues: (signal?: AbortSignal) => apiCall<Dict>('/dco/venues', { signal }),
  registerVenue: (data: FormData) => apiCall<Dict>('/dco/register-venue', { method: 'POST', body: data }),
  searchPlayers: (q: string, signal?: AbortSignal) => apiCall<{ results: Dict[] }>(`/dco/search-players${query({ q, type: 'player' })}`, { signal }),
  /** Registered players or clubs for the bio update (dco_dashboard_routes.py). */
  searchBioTargets: (kind: 'player' | 'club', q: string, signal?: AbortSignal) => apiCall<{ results: Dict[] }>(`/dco/search-players${query({ q, type: kind })}`, { signal }),
  /** The token price, the officer's balance and what is saved today. */
  bioQuote: (kind: 'player' | 'club', targetId: string, signal?: AbortSignal) => apiCall<BioQuote>(`/dco/bio-update/quote${query({ target_type: kind, target_id: targetId })}`, { signal }),
  /** `idempotencyKey` makes a retried save safe: the officer is charged once. */
  updateBio: (kind: 'player' | 'club', targetId: string, bio: string, achievements: BioAchievement[], idempotencyKey: string) =>
    apiCall<Dict>('/dco/update-bio', { method: 'POST', body: form({ target_type: kind, target_id: targetId, bio, achievements: JSON.stringify(achievements), idempotency_key: idempotencyKey }) }),
};

/* ── Finance & activity (dco_dashboard_routes.py) ───────────── */
export const financeApi = {
  tokenInfo: (signal?: AbortSignal) => apiCall<{ balance: number; expiry: string; packages: TokenPackage[]; bank_details: Dict }>('/dco/token-info', { signal }),
  transactions: (id: string, page: number, signal?: AbortSignal) => apiCall<{ items: Dict[]; total: number; totalPages: number }>(`${dco(id)}/token-transactions${query({ page, limit: 10 })}`, { signal }),
  purchaseIntent: (planId: string) => apiCall<Dict>('/dco/token-purchase/intent', jsonBody('POST', { plan_id: planId, role: 'DCO' })),
  purchase: (planId: string, txRef: string, intentId: string, proof: File) => apiCall<Dict>('/dco/token-purchase', { method: 'POST', body: form({ plan_id: planId, tx_ref: txRef, intent_id: intentId, role: 'DCO', proof }) }),
  earnings: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${dco(id)}/earnings`, { signal }),
  payouts: (id: string, signal?: AbortSignal) => apiCall<{ requests: Dict[] }>(`${dco(id)}/payout-requests`, { signal }),
  requestPayout: (id: string, amount: number, idempotencyKey: string) => apiCall<Dict>(`${dco(id)}/payout-requests`, jsonBody('POST', { amount, idempotency_key: idempotencyKey })),
  withdrawalAccount: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${dco(id)}/withdrawal-account`, { signal }),
  saveWithdrawalAccount: (id: string, account: Dict) => apiCall<Dict>(`${dco(id)}/withdrawal-account`, jsonBody('PATCH', account)),
  submissions: (id: string, params: { page: number; status?: string; entity?: string; search?: string }, signal?: AbortSignal) =>
    apiCall<{ items: Submission[]; total: number; totalPages: number }>(`${dco(id)}/submissions${query({ ...params, limit: 10 })}`, { signal }),
  submissionSummary: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${dco(id)}/submissions/summary`, { signal }),
};

/* ── Notifications (live_match_service.py) ──────────────────── */
export const notificationApi = {
  list: (signal?: AbortSignal) => apiCall<{ notifications: DcoNotification[]; unread: number }>('/dco/notifications', { signal }),
  read: (id: string) => apiCall<Dict>(`/dco/notifications/${enc(id)}/read`, { method: 'PATCH' }),
  readAll: () => apiCall<Dict>('/dco/notifications/read-all', { method: 'PATCH' }),
  remove: (id: string) => apiCall<Dict>(`/dco/notifications/${enc(id)}`, { method: 'DELETE' }),
};

/* ── Support (dco_dashboard_routes.py) ──────────────────────── */
/** The officer's side of the conversation with their supervisor. */
export const supervisorApi = {
  chat: (signal?: AbortSignal) => apiCall<{ supervisor: { name: string; phone: string; email: string } | null; messages: { id: string; sender: string; message: string; created_at: string | null }[] }>('/dco/supervisor-chat', { signal }),
  send: (message: string) => apiCall<Dict>('/dco/supervisor-chat', jsonBody('POST', { message })),
};

export const supportApi = {
  tickets: (signal?: AbortSignal) => apiCall<{ tickets: SupportTicket[] }>('/dco/support/tickets', { signal }),
  open: (reason: string, message: string) => apiCall<Dict>('/dco/support/tickets', jsonBody('POST', { reason, message, role: 'dco' })),
  messages: (ticketId: string, signal?: AbortSignal) => apiCall<{ messages: SupportMessage[] }>(`/dco/support/chat/${enc(ticketId)}`, { signal }),
  send: (ticketId: string, message: string) => apiCall<Dict>(`/dco/support/chat/${enc(ticketId)}`, jsonBody('POST', { sender: 'user', message })),
};
