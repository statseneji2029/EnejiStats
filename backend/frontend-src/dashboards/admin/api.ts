/**
 * EnejiStats Admin Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to.
 * Nothing here invents a route: each path below exists in backend/app
 * (admin_dashboard_routes.py, pricing_routes.py, match_centre_routes.py,
 * auth.py, public location routes).
 */
import type { AdminUser, BootstrapContext, Dict } from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'admin',
  apiBase: '/api',
  loginUrl: '/login',
  brandLogo: '/static/images/eneji-stats-branding.png',
  ...(typeof window !== 'undefined' ? window.__ENEJI_BOOTSTRAP__ : undefined),
};

const TOKEN_KEYS = ['enejistats_token', 'adm_token'];
/** Keys written by the sign-in page. Only these are cleared on sign-out. */
const SESSION_KEYS = [
  'enejistats_token', 'enejistats_role', 'enejistats_user_id', 'enejistats_name',
  'enejistats_avatar', 'enejistats_remember', 'token', 'auth_token', 'user', 'currentUser', 'adm_token',
];
const DEFAULT_TIMEOUT_MS = 25000;

export class ApiError extends Error {
  status: number;
  data: Dict;
  constructor(message: string, status: number, data: Dict = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export interface ApiOptions extends RequestInit { timeoutMs?: number; }

/** The session cookie is the primary credential; a token saved by the sign-in page is sent as well when present. */
const readToken = (): string | null => {
  for (const store of [localStorage, sessionStorage]) {
    try {
      for (const key of TOKEN_KEYS) { const value = store.getItem(key); if (value) return value; }
    } catch { /* storage unavailable */ }
  }
  return null;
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
  if (detail && typeof detail === 'object' && typeof (detail as Dict).message === 'string' && (detail as Dict).message) return (detail as Dict).message as string;
  if (typeof body.message === 'string' && body.message) return body.message;
  if (status === 403) return 'Your account is not allowed to do this.';
  return `Request failed (HTTP ${status})`;
};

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
  return { signal: controller.signal, done: () => { if (timer) window.clearTimeout(timer); signal?.removeEventListener('abort', onAbort); } };
};

/** Call a FastAPI endpoint. `endpoint` is relative to the API base (e.g. `/admin/users`). */
export async function apiCall<T = any>(endpoint: string, opts: ApiOptions = {}): Promise<T> {
  const { timeoutMs, headers: extraHeaders, signal, ...rest } = opts;
  const isForm = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  const token = readToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(isForm || rest.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((extraHeaders as Record<string, string> | undefined) ?? {}),
  };
  const url = endpoint.startsWith('/api/') ? endpoint : `${bootstrap.apiBase}${endpoint}`;
  const guard = withTimeout(signal, timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const response = await fetch(url, { credentials: 'include', cache: 'no-store', ...rest, headers, signal: guard.signal });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      if (response.status === 401 && !endpoint.includes('/pricing/reauth')) redirectToLogin();
      throw new ApiError(errorMessage(payload, response.status), response.status, (payload ?? {}) as Dict);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json().catch(() => ({}))) as T;
  } finally {
    guard.done();
  }
}

export const isAbortError = (error: unknown): boolean =>
  error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError');
export const isAuthError = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);
export const messageOf = (error: unknown, fallback = 'Something went wrong. Please try again.'): string => {
  if (error instanceof ApiError) return error.message;
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'The server took too long to respond.';
  return fallback;
};

const body = (method: string, data?: unknown): ApiOptions => ({ method, body: JSON.stringify(data ?? {}) });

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
/** Build a query string, leaving out empty values. */
export const query = (params: Dict): string => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') search.set(key, String(value)); });
  const out = search.toString();
  return out ? `?${out}` : '';
};
type Sig = AbortSignal | undefined;
const get = <T = Dict>(path: string, signal?: Sig, timeoutMs?: number) => apiCall<T>(path, { signal, timeoutMs });

/* ── Session ────────────────────────────────────────────────── */
export const authApi = {
  me: (signal?: Sig) => get<AdminUser>('/admin/me', signal),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
};

/* ── The administrator's notifications ──────────────────────── */
export const notificationsApi = {
  list: (signal?: Sig) => get<{ notifications: Dict[]; unread: number }>('/admin/notifications', signal),
  read: (id: string) => apiCall<Dict>(`/admin/notifications/${enc(id)}/read`, { method: 'PATCH' }),
  readAll: () => apiCall<Dict>('/admin/notifications/read-all', { method: 'PATCH' }),
};

/* ── Accounts (admin_dashboard_routes.py) ───────────────────── */
export const usersApi = {
  list: (p: { search?: string; type?: string; status?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/users${query(p)}`, signal, 45000),
  detail: (uid: string, signal?: Sig) => get(`/admin/users/${enc(uid)}`, signal),
  action: (uid: string, action: 'activate' | 'suspend' | 'unsuspend' | 'verify' | 'delete', reason = '') => apiCall<Dict>(`/admin/users/${enc(uid)}/${action}`, body('POST', { reason })),
  message: (uid: string, subject: string, message: string) => apiCall<Dict>(`/admin/users/${enc(uid)}/message`, body('POST', { subject, message })),
  tokens: (uid: string, kind: 'credit' | 'debit', amount: number, reason: string) => apiCall<Dict>(`/admin/users/${enc(uid)}/tokens/${kind}`, body('POST', { amount, reason })),
  pendingScouts: (signal?: Sig) => get('/admin/pending-scouts', signal),
  pendingPlayers: (signal?: Sig) => get('/admin/pending-players', signal),
  decide: (kind: 'scout' | 'player', id: string, approve: boolean, reason = '') => apiCall<Dict>(`/admin/${approve ? 'approve' : 'reject'}-${kind}/${enc(id)}`, body('POST', approve ? {} : { reason })),
  backgroundChecks: (p: { status?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/background-checks${query(p)}`, signal),
  decideBackground: (uid: string, approve: boolean, reason = '') => apiCall<Dict>(`/admin/background-checks/${enc(uid)}/${approve ? 'approve' : 'reject'}`, body('POST', approve ? {} : { reason })),
  deletionRequests: (p: { status?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/account-deletions${query(p)}`, signal),
  decideDeletion: (requestId: string, approve: boolean, reason = '') => apiCall<Dict>(`/admin/account-deletions/${enc(requestId)}/${approve ? 'approve' : 'decline'}`, body('POST', { reason })),
  staff: (p: { search?: string; role?: string; state?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/sub-admins${query(p)}`, signal),
  createStaff: (data: Dict) => apiCall<Dict>('/admin/sub-admins', body('POST', data)),
  deleteStaff: (id: string) => apiCall<Dict>(`/admin/sub-admins/${enc(id)}`, { method: 'DELETE' }),
  lookup: (role: string, q: string, signal?: Sig) => get(`/admin/entity-details/${enc(role)}/${enc(q)}`, signal),
};

/* ── Finance ────────────────────────────────────────────────── */
export type PaymentAction = 'approve' | 'reject' | 'mark-pnr';
export const financeApi = {
  payments: (p: { status?: string; month?: string; search?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/payment-intents${query(p)}`, signal),
  paymentAction: (txRef: string, action: PaymentAction, reason = '') => apiCall<Dict>(`/admin/payment-intents/${enc(txRef)}/${action}`, body('POST', { reason })),
  subscriptions: (p: { status?: string; user_type?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/subscriptions${query(p)}`, signal),
  grantSubscription: (data: { user_id: string; plan: string; days: number; note: string }) => apiCall<Dict>('/admin/subscriptions/grant', body('POST', data)),
  extendSubscription: (uid: string, days: number) => apiCall<Dict>(`/admin/subscriptions/${enc(uid)}/extend`, body('POST', { days })),
  cancelSubscription: (uid: string) => apiCall<Dict>(`/admin/subscriptions/${enc(uid)}/cancel`, body('POST')),
  sendTrialWarnings: () => apiCall<Dict>('/admin/subscriptions/send-trial-warnings', body('POST')),
  payouts: (p: { status?: string; role?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/payout-requests${query(p)}`, signal),
  approvePayout: (id: string, transactionRef: string) => apiCall<Dict>(`/admin/payout-requests/${enc(id)}/approve`, body('POST', transactionRef ? { transaction_ref: transactionRef } : {})),
  rejectPayout: (id: string, reason: string) => apiCall<Dict>(`/admin/payout-requests/${enc(id)}/reject`, body('POST', { reason })),
  tokenOverview: (signal?: Sig) => get('/admin/tokens/overview', signal),
  tokenHistory: (p: { type?: string; limit: number }, signal?: Sig) => get(`/admin/tokens/history${query({ ...p, sort: 'desc' })}`, signal),
  adjustTokens: (kind: 'credit' | 'debit', data: { user_id: string; user_type: string; amount: number; reason: string }) => apiCall<Dict>(`/admin/tokens/${kind}`, body('POST', data)),
};

/* ── Operations ─────────────────────────────────────────────── */
export const opsApi = {
  statsRequests: (page: number, limit: number, signal?: Sig) => get(`/admin/stats-requests/all${query({ page, limit })}`, signal, 60000),
  assignStats: (rid: string, data: { assignee_id?: string; supervisor_id?: string; notes?: string }) => apiCall<Dict>(`/admin/stats-requests/${enc(rid)}/assign`, { ...body('POST', { request_id: rid, role: 'dco', ...data }), timeoutMs: 60000 }),
  bulkAssignStats: (assignments: { request_id: string; dco_id?: string; supervisor_id?: string }[], notes: string) => apiCall<Dict>('/admin/stats-requests/bulk-assign', { ...body('POST', { assignments, notes }), timeoutMs: 90000 }),
  rejectStats: (rid: string, reason: string) => apiCall<Dict>(`/admin/stats-requests/${enc(rid)}/reject`, body('POST', { reason })),
  completeStats: (rid: string) => apiCall<Dict>(`/admin/stats-requests/${enc(rid)}/complete`, body('POST')),
  resolveTokens: (rid: string, refund: number | Dict<number>, reason: string) => apiCall<Dict>(`/admin/stats-requests/${enc(rid)}/resolve-tokens`, body('POST', { refund, reason })),
  available: (p: Dict, signal?: Sig) => get(`/admin/dco/available${query(p)}`, signal, 45000),
  assignments: (p: { status?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/assignments${query(p)}`, signal),
  tiers: (signal?: Sig) => get('/admin/tier-management', signal),
  setTier: (id: string, tier: number) => apiCall<Dict>(`/admin/data-scouts/${enc(id)}/tier`, body('PATCH', { tier })),
};

/* ── Match Centre (match_centre_routes.py) ──────────────────── */
export const matchApi = {
  matches: (p: { status?: string; q?: string; limit: number; offset: number }, signal?: Sig) => get(`/admin/match-centre/matches${query(p)}`, signal, 45000),
  clubs: (q: string, signal?: Sig) => get(`/admin/match-centre/teams${query({ q })}`, signal),
  venues: (q: string, signal?: Sig) => get(`/admin/match-centre/venues${query({ q })}`, signal),
  supervisors: (signal?: Sig) => get('/admin/match-centre/supervisors', signal),
  categories: (signal?: Sig) => get('/admin/match-centre/match-categories', signal),
  competitions: (signal?: Sig) => get('/admin/match-centre/competitions', signal),
  create: (data: Dict) => apiCall<Dict>('/admin/match-centre/matches', { ...body('POST', data), timeoutMs: 60000 }),
  setSupervisors: (matchId: string, supervisorIds: string[]) => apiCall<Dict>(`/admin/match-centre/matches/${enc(matchId)}/supervisors`, body('PATCH', { supervisor_ids: supervisorIds })),
  setStatus: (matchId: string, data: { status: string; reason?: string; match_date?: string; match_time?: string; match_timezone?: string }) => apiCall<Dict>(`/admin/match-centre/matches/${enc(matchId)}/status`, { ...body('PATCH', data), timeoutMs: 60000 }),
  dispatch: (matchId: string, data: { dco_id?: string; supervisor_id?: string; notes?: string }) => apiCall<Dict>(`/admin/match-centre/matches/${enc(matchId)}/assign`, { ...body('POST', data), timeoutMs: 60000 }),
  audit: (matchId: string, signal?: Sig) => get(`/admin/match-centre/matches/${enc(matchId)}/audit`, signal),
};

/* ── Messages ───────────────────────────────────────────────── */
export const messagesApi = {
  history: (limit: number, signal?: Sig) => get(`/admin/messages/history${query({ limit })}`, signal),
  send: (data: { title: string; message: string; target_group: string }) => apiCall<Dict>('/admin/messages/send', body('POST', data)),
  tickets: (p: { status?: string; page: number; limit: number }, signal?: Sig) => get(`/admin/support/tickets${query(p)}`, signal),
  ticket: (id: string, signal?: Sig) => get(`/admin/support/tickets/${enc(id)}`, signal),
  reply: (id: string, message: string) => apiCall<Dict>(`/admin/support/tickets/${enc(id)}/reply`, body('POST', { message })),
  setTicketStatus: (id: string, status: string) => apiCall<Dict>(`/admin/support/tickets/${enc(id)}/status`, body('PATCH', { status })),
};

/* ── Settings & pricing (admin_dashboard_routes.py, pricing_routes.py) ── */
export const settingsApi = {
  get: (signal?: Sig) => get('/admin/settings', signal),
  /** Pricing fields need a fresh password confirmation; pass the single-use token from `reauth`. */
  save: (changes: Dict, reauthToken?: string) => apiCall<Dict>('/admin/settings', { ...body('PATCH', changes), headers: reauthToken ? { 'X-Pricing-Reauth-Token': reauthToken } : undefined }),
  reauth: (password: string) => apiCall<{ reauth_token: string; expires_in: number }>('/admin/pricing/reauth', body('POST', { password })),
  bank: (signal?: Sig) => get('/admin/bank-details', signal),
  saveBank: (data: Dict) => apiCall<Dict>('/admin/bank-details', body('POST', data)),
  countries: (signal?: Sig) => get('/admin/pricing/countries', signal),
  setCountry: (code: string, multiplier: number, reauthToken: string) => apiCall<Dict>(`/admin/pricing/country/${enc(code)}`, { ...body('PATCH', { multiplier }), headers: { 'X-Pricing-Reauth-Token': reauthToken } }),
  resetCountry: (code: string, reauthToken: string) => apiCall<Dict>(`/admin/pricing/country/${enc(code)}`, { method: 'DELETE', headers: { 'X-Pricing-Reauth-Token': reauthToken } }),
  setRegion: (region: string, multiplier: number, forceAll: boolean, reauthToken: string) => apiCall<Dict>(`/admin/pricing/region/${enc(region)}`, { ...body('PATCH', { multiplier, force_all: forceAll }), headers: { 'X-Pricing-Reauth-Token': reauthToken } }),
};

/* ── Competitions and levels catalogue (catalogue_routes.py) ── */
export const catalogueApi = {
  competitions: (q: string, signal?: Sig) => get(`/admin/catalogue/competitions${query({ q })}`, signal),
  createCompetition: (data: Dict) => apiCall<Dict>('/admin/catalogue/competitions', body('POST', data)),
  updateCompetition: (id: string, data: Dict) => apiCall<Dict>(`/admin/catalogue/competitions/${enc(id)}`, body('PUT', data)),
  deleteCompetition: (id: string, force: boolean) => apiCall<Dict>(`/admin/catalogue/competitions/${enc(id)}${query({ force: force ? 'true' : '' })}`, { method: 'DELETE' }),
  levels: (signal?: Sig) => get('/admin/catalogue/levels', signal),
  createLevel: (data: Dict) => apiCall<Dict>('/admin/catalogue/levels', body('POST', data)),
  updateLevel: (id: string, data: Dict) => apiCall<Dict>(`/admin/catalogue/levels/${enc(id)}`, body('PUT', data)),
  deleteLevel: (id: string) => apiCall<Dict>(`/admin/catalogue/levels/${enc(id)}`, { method: 'DELETE' }),
  /** Duplicate check while a name is typed: the exact entry, similar entries and the ID the name would get. */
  check: (kind: 'competition' | 'level', name: string, exclude: string, signal?: Sig) => get(`/admin/catalogue/check${query({ kind, name, exclude })}`, signal),
};

/* ── Public location lists used by filters ──────────────────── */
export const locationApi = {
  countries: (signal?: Sig) => get('/public/countries', signal),
  states: (countryCode: string, signal?: Sig) => get(`/public/states${query({ country_code: countryCode })}`, signal),
  lgas: (countryCode: string, state: string, signal?: Sig) => get(`/public/lgas${query({ state, country_code: countryCode })}`, signal),
};
