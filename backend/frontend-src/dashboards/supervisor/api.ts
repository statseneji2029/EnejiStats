/**
 * EnejiStats Supervisor Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to. Each path exists in
 * backend/app (supervisor_dashboard_routes.py, auth.py, club_dashboard_routes.py for support).
 */
import type {
  BootstrapContext, ChatMessage, ChatThread, ControlRoom, Dict, Earnings, MatchCard, MatchDetail, Notice, Overview,
  Payout, Submission, SupportTicket, TeamOfficer, WorkRow,
} from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'supervisor',
  apiBase: '/api',
  loginUrl: '/login',
  brandLogo: '/static/images/eneji-stats-branding.png',
  ...(typeof window !== 'undefined' ? window.__ENEJI_BOOTSTRAP__ : undefined),
};

const TOKEN_KEY = 'enejistats_token';
/** Keys written by the sign-in page. Only these are cleared on sign-out. */
const SESSION_KEYS = [
  'enejistats_token', 'enejistats_role', 'enejistats_user_id', 'enejistats_name',
  'enejistats_avatar', 'enejistats_remember', 'token', 'auth_token', 'user', 'currentUser', 'supervisor_token',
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
  try { return localStorage.getItem(TOKEN_KEY) || localStorage.getItem('supervisor_token'); } catch { return null; }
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

/** Remove the sign-in session from this browser and leave the supervisor's other local data alone. */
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
const sup = (id: string) => `/supervisor/${enc(id)}`;
export const readSessionToken = readToken;

export const authApi = {
  me: (signal?: AbortSignal) => apiCall<Dict>('/auth/me', { signal }),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiCall<Dict>('/auth/change-password', jsonBody('POST', { current_password: currentPassword, new_password: newPassword })),
};

export const operationsApi = {
  overview: (id: string, signal?: AbortSignal) => apiCall<Overview>(`${sup(id)}/overview`, { signal, timeoutMs: 45000 }),
  controlRoom: (id: string, signal?: AbortSignal) => apiCall<ControlRoom>(`${sup(id)}/live-monitoring`, { signal, timeoutMs: 45000 }),
  matches: (id: string, signal?: AbortSignal) => apiCall<{ matches: MatchCard[] }>(`${sup(id)}/matches`, { signal, timeoutMs: 45000 }),
  match: (id: string, matchId: string, signal?: AbortSignal) => apiCall<MatchDetail>(`${sup(id)}/matches/${enc(matchId)}`, { signal, timeoutMs: 45000 }),
  giveStats: (id: string, matchId: string, data: { dco_id: string; player_id: string; heatmap: boolean }) =>
    apiCall<Dict>(`${sup(id)}/matches/${enc(matchId)}/give-stats`, { ...jsonBody('POST', data), timeoutMs: 60000 }),
  assign: (id: string, matchId: string, data: { dco_id: string; player_ids: string[]; team: boolean; notes: string }) =>
    apiCall<Dict>(`${sup(id)}/matches/${enc(matchId)}/assign`, { ...jsonBody('POST', data), timeoutMs: 60000 }),
  recruit: (id: string, matchId: string, dcoId: string, standby: boolean) =>
    apiCall<Dict>(`${sup(id)}/matches/${enc(matchId)}/recruit`, jsonBody('POST', { dco_id: dcoId, standby })),
  release: (id: string, matchId: string, dcoId: string) =>
    apiCall<Dict>(`${sup(id)}/matches/${enc(matchId)}/release`, jsonBody('POST', { dco_id: dcoId })),
  assignments: (id: string, signal?: AbortSignal) => apiCall<WorkRow[]>(`${sup(id)}/assignments`, { signal, timeoutMs: 45000 }),
  createUnlisted: (id: string, data: Dict) => apiCall<Dict>(`${sup(id)}/assignments/create`, jsonBody('POST', data)),
  withdraw: (id: string, assignmentId: string) => apiCall<Dict>(`${sup(id)}/assignments/${enc(assignmentId)}/withdraw`, { method: 'POST' }),
  sendOld: (id: string, assignmentId: string) => apiCall<Dict>(`${sup(id)}/assignments/${enc(assignmentId)}/send`, { method: 'POST' }),
  deleteOld: (id: string, assignmentId: string) => apiCall<Dict>(`${sup(id)}/assignments/${enc(assignmentId)}/delete`, { method: 'DELETE' }),
};

export const teamApi = {
  list: (id: string, signal?: AbortSignal) => apiCall<TeamOfficer[]>(`${sup(id)}/dcos`, { signal, timeoutMs: 45000 }),
  add: (id: string, email: string) => apiCall<Dict>(`${sup(id)}/dcos/add`, jsonBody('POST', { email })),
  remove: (id: string, dcoId: string) => apiCall<Dict>(`${sup(id)}/dcos/${enc(dcoId)}/remove`, { method: 'DELETE' }),
};

export const reviewApi = {
  pending: (id: string, signal?: AbortSignal) => apiCall<Submission[]>(`${sup(id)}/pending-approvals`, { signal, timeoutMs: 45000 }),
  history: (id: string, status: string, signal?: AbortSignal) =>
    apiCall<Submission[]>(`${sup(id)}/submissions-history?status=${enc(status)}`, { signal, timeoutMs: 45000 }),
  detail: (id: string, submissionId: string, signal?: AbortSignal) => apiCall<Submission>(`${sup(id)}/submissions/${enc(submissionId)}`, { signal }),
  approve: (id: string, submissionId: string, notes: string) =>
    apiCall<Dict>(`${sup(id)}/submissions/${enc(submissionId)}/approve`, { ...jsonBody('POST', { notes }), timeoutMs: 45000 }),
  reject: (id: string, submissionId: string, notes: string) =>
    apiCall<Dict>(`${sup(id)}/submissions/${enc(submissionId)}/reject`, jsonBody('POST', { notes })),
};

export const financeApi = {
  earnings: (id: string, signal?: AbortSignal) => apiCall<Earnings>(`${sup(id)}/earnings`, { signal }),
  payouts: (id: string, signal?: AbortSignal) => apiCall<Payout[]>(`${sup(id)}/payout-requests`, { signal }),
  requestPayout: (id: string, amount: number) => apiCall<Payout>(`${sup(id)}/payout-requests`, jsonBody('POST', { amount })),
  account: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${sup(id)}/withdrawal-account`, { signal }),
  saveAccount: (id: string, data: Dict) => apiCall<Dict>(`${sup(id)}/withdrawal-account`, jsonBody('PATCH', data)),
};

export const notificationApi = {
  list: (id: string, signal?: AbortSignal) => apiCall<Notice[]>(`${sup(id)}/notifications`, { signal }),
  read: (id: string, noticeId: string) => apiCall<Dict>(`${sup(id)}/notifications/${enc(noticeId)}/read`, { method: 'PATCH' }),
  readAll: (id: string) => apiCall<Dict>(`${sup(id)}/notifications/read-all`, { method: 'PATCH' }),
  remove: (id: string, noticeId: string) => apiCall<Dict>(`${sup(id)}/notifications/${enc(noticeId)}`, { method: 'DELETE' }),
};

export const chatApi = {
  threads: (id: string, signal?: AbortSignal) => apiCall<ChatThread[]>(`${sup(id)}/chat/threads`, { signal }),
  messages: (id: string, threadId: string, signal?: AbortSignal) => apiCall<ChatMessage[]>(`${sup(id)}/chat/threads/${enc(threadId)}/messages`, { signal }),
  send: (id: string, threadId: string, message: string) => apiCall<ChatMessage>(`${sup(id)}/chat/threads/${enc(threadId)}/send`, jsonBody('POST', { message })),
};

export const supportApi = {
  tickets: (signal?: AbortSignal) => apiCall<{ tickets: SupportTicket[] }>('/support/tickets', { signal }),
  open: (reason: string) => apiCall<{ ticket_id: string }>('/support/tickets', jsonBody('POST', { reason })),
  messages: (ticketId: string, signal?: AbortSignal) => apiCall<{ messages: Dict[] }>(`/support/chat/${enc(ticketId)}`, { signal }),
  send: (ticketId: string, text: string) => apiCall<Dict>(`/support/chat/${enc(ticketId)}`, jsonBody('POST', { text })),
};

export const accountApi = {
  profile: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${sup(id)}/profile`, { signal }),
  saveProfile: (id: string, data: Dict) => apiCall<Dict>(`${sup(id)}/profile`, jsonBody('PATCH', data)),
  photo: (id: string, file: File) => { const data = new FormData(); data.append('photo', file); return apiCall<Dict>(`${sup(id)}/photo`, { method: 'POST', body: data }); },
  subscription: (id: string, signal?: AbortSignal) => apiCall<Dict>(`${sup(id)}/subscription`, { signal }),
  subscriptionHistory: (id: string, signal?: AbortSignal) => apiCall<Dict[]>(`${sup(id)}/subscription/history`, { signal }),
};
