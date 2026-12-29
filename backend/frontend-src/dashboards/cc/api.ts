/**
 * EnejiStats Customer Care Dashboard — API client.
 *
 * One fetch wrapper plus every FastAPI endpoint this dashboard talks to.
 * Nothing is imported from another dashboard's folder.
 */
import type { BootstrapContext, Dict } from './types';

declare global {
  interface Window { __ENEJI_BOOTSTRAP__?: Partial<BootstrapContext>; }
}

export const bootstrap: BootstrapContext = {
  dashboard: 'cc',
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

export const readSessionToken = (): string | null => {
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
  if (typeof body.error === 'string' && body.error) return body.error;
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

/** Call a FastAPI endpoint. `endpoint` is relative to the API base; a full `/api/...` path bypasses the base. */
export async function apiCall<T = any>(endpoint: string, opts: ApiOptions = {}): Promise<T> {
  const { timeoutMs, headers: extraHeaders, signal, ...rest } = opts;
  const isForm = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  const token = readSessionToken();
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
      // The session ended (signed out elsewhere, or expired): nothing here can succeed any more.
      if (response.status === 401 && !endpoint.includes('/auth/')) redirectToLogin();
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

/** Build a query string, leaving out empty values; arrays repeat the key. */
export const query = (params: Record<string, unknown>): string => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (Array.isArray(value)) value.forEach((item) => { if (item !== '' && item != null) search.append(key, String(item)); });
    else if (value !== '' && value !== null && value !== undefined && value !== false) search.set(key, String(value));
  });
  const text = search.toString();
  return text ? `?${text}` : '';
};

/** Remove the sign-in session from this browser and leave other local data alone. */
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

export const enc = encodeURIComponent;

export const authApi = {
  me: (signal?: AbortSignal) => apiCall<Dict>('/auth/me', { signal }),
  logout: () => apiCall<Dict>('/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiCall<Dict>('/auth/change-password', jsonBody('POST', { current_password: currentPassword, new_password: newPassword })),
};

/** Countries, regions and sub-regions come from the server's location module. */
export const locationApi = {
  countries: (signal?: AbortSignal) => apiCall<Dict>('/public/countries', { signal }),
  regions: (country: string, signal?: AbortSignal) => apiCall<Dict>(`/public/countries/${enc(country)}/regions`, { signal }),
  subregions: (country: string, region: string, signal?: AbortSignal) =>
    apiCall<Dict>(`/public/countries/${enc(country)}/regions/${enc(region)}/subregions`, { signal }),
};

// ── Customer Care endpoints (backend/app/customer_care.py) ──
import type { AgentProfile, Availability, ChatMessage, Ticket, TicketState } from './types';

export const careApi = {
  me: (signal?: AbortSignal) => apiCall<AgentProfile>('/customer-care/me', { signal }),
  setStatus: (id: string, status: Availability) => apiCall<Dict>(`/customer-care/agents/${enc(id)}/status`, jsonBody('PATCH', { status })),
  saveProfile: (data: { name?: string; phone?: string }) => apiCall<Dict>('/customer-care/profile', jsonBody('PATCH', data)),
  queue: (signal?: AbortSignal) => apiCall<{ tickets: Ticket[]; total: number }>('/customer-care/queue', { signal }),
  accept: (ticketId: string) => apiCall<{ ticket: Ticket }>(`/customer-care/queue/${enc(ticketId)}/accept`, { method: 'POST' }),
  chats: (signal?: AbortSignal) => apiCall<{ tickets: Ticket[]; total: number }>('/customer-care/chats', { signal }),
  chat: (ticketId: string, signal?: AbortSignal) => apiCall<{ ticket: Ticket }>(`/customer-care/chats/${enc(ticketId)}`, { signal }),
  messages: (ticketId: string, signal?: AbortSignal) => apiCall<{ messages: ChatMessage[]; state: TicketState }>(`/customer-care/chats/${enc(ticketId)}/messages`, { signal }),
  send: (ticketId: string, text: string) => apiCall<{ message: ChatMessage }>(`/customer-care/chats/${enc(ticketId)}/messages`, jsonBody('POST', { text })),
  note: (ticketId: string, note: string) => apiCall<{ note: { note: string; by: string; at: string | null } }>(`/customer-care/chats/${enc(ticketId)}/notes`, jsonBody('POST', { note })),
  release: (ticketId: string) => apiCall<Dict>(`/customer-care/chats/${enc(ticketId)}/release`, { method: 'POST' }),
  end: (ticketId: string, outcome: 'resolved' | 'escalated', notes: string) => apiCall<Dict>(`/customer-care/chats/${enc(ticketId)}/end`, jsonBody('POST', { outcome, notes })),
  history: (id: string, page: number, outcome: string, signal?: AbortSignal) =>
    apiCall<{ tickets: Ticket[]; total: number; page: number; pages: number }>(`/customer-care/agents/${enc(id)}/history${query({ page, outcome, limit: 15 })}`, { signal }),
};
