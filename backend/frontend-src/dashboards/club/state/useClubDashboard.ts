/**
 * Club dashboard data store.
 *
 * Loads every data source the dashboard shows from the live FastAPI
 * endpoints, keeps them fresh with visibility-aware polling, and reports
 * exactly which sources failed so the UI can say so instead of inventing data.
 * Every tab (Profile, Stats, Squad, Match Centre …) reads this one store, so a
 * change made in one tab is visible in all the others without a reload.
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { clubApi, isAbortError, isAuthError, platformApi, redirectToLogin, readSessionToken } from '../api';
import { useLiveChannel, useLiveRefresh } from '../lib/live';
import type {
  Achievement, Club, ClubNotification, ClubPhoto, Competition, Country, Dict, ManagementPerson, MatchCentreView, MatchRecord,
  MatchRequests, PaymentKind, SquadPlayer, TabId, ToastFn, TokenPackage, TokenWallet, Transaction, YouTubeVideo,
} from '../types';
import type { PaymentResume } from '../components/PaymentWizard';

export interface DashboardData {
  club: Club | null;
  management: ManagementPerson[];
  ytVideos: YouTubeVideo[];
  photos: ClubPhoto[];
  tokens: TokenWallet;
  tokenPackages: TokenPackage[];
  tokenCosts: Dict;
  transactions: Transaction[];
  seasonStats: Dict;
  summaryStats: Dict;
  matches: MatchRecord[];
  fixtures: Dict[];
  notifications: ClubNotification[];
  achievements: Achievement[];
  competitions: Competition[];
  statsRequests: Dict[];
  matchRequests: MatchRequests;
  squad: SquadPlayer[];
  countries: Country[];
}

export type Scope =
  | 'profile' | 'summary' | 'matches' | 'fixtures' | 'tokens' | 'transactions' | 'notifications' | 'achievements'
  | 'competitions' | 'tokenCosts' | 'statsRequests' | 'matchRequests' | 'squad' | 'countries';

export const SCOPE_LABELS: Record<Scope, string> = {
  profile: 'club profile', summary: 'season statistics', matches: 'match results', fixtures: 'upcoming fixtures',
  tokens: 'token balance', transactions: 'transactions', notifications: 'notifications', achievements: 'achievements',
  competitions: 'competitions', tokenCosts: 'token packages', statsRequests: 'stats requests',
  matchRequests: 'match requests', squad: 'squad', countries: 'country list',
};

const ALL_SCOPES = Object.keys(SCOPE_LABELS) as Scope[];
/** Refreshed every 30 seconds while the page is visible, so the other club's and players' actions show up. */
const POLL_SCOPES: Scope[] = ['notifications', 'tokens', 'statsRequests', 'matchRequests', 'fixtures', 'matches', 'summary', 'transactions'];
const POLL_MS = 30000;

const EMPTY: DashboardData = {
  club: null, management: [], ytVideos: [], photos: [], tokens: { balance: 0, locked: 0 }, tokenPackages: [], tokenCosts: {},
  transactions: [], seasonStats: {}, summaryStats: {}, matches: [], fixtures: [], notifications: [], achievements: [],
  competitions: [], statsRequests: [], matchRequests: { sent: [], received: [] }, squad: [], countries: [],
};

export const list = <T,>(value: unknown, ...keys: string[]): T[] => {
  if (Array.isArray(value)) return value as T[];
  const record = (value ?? {}) as Record<string, unknown>;
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as T[];
  return [];
};

type Patch = Partial<DashboardData> | ((current: DashboardData) => Partial<DashboardData>);

const LOADERS: Record<Scope, (uid: string, signal: AbortSignal) => Promise<Patch>> = {
  profile: async (uid, signal) => {
    const club = await clubApi.profile(uid, signal);
    return {
      club,
      management: Array.isArray(club.management) ? club.management.filter((p) => p && p.name) : [],
      ytVideos: Array.isArray(club.youtube_videos) ? club.youtube_videos : [],
      photos: Array.isArray(club.media_photos) ? club.media_photos.filter((p) => p && p.url) : [],
    };
  },
  summary: async (uid, signal) => {
    const data = await clubApi.statsSummary(uid, signal);
    return { seasonStats: data.season_stats || data.stats || {}, summaryStats: data.summary_stats || data.summary || {} };
  },
  matches: async (uid, signal) => ({ matches: list<MatchRecord>(await clubApi.matches(uid, signal), 'matches') }),
  fixtures: async (uid, signal) => ({ fixtures: list<Dict>(await clubApi.upcomingFixtures(uid, signal), 'fixtures') }),
  tokens: async (uid, signal) => {
    const wallet = await clubApi.tokens(uid, signal);
    return { tokens: { ...wallet, balance: Number(wallet?.balance ?? 0), locked: Number(wallet?.locked ?? 0) } };
  },
  transactions: async (uid, signal) => ({ transactions: list<Transaction>(await clubApi.transactions(uid, signal), 'transactions') }),
  notifications: async (uid, signal) => ({ notifications: list<ClubNotification>(await clubApi.notifications(uid, signal), 'notifications') }),
  achievements: async (uid, signal) => ({ achievements: list<Achievement>(await clubApi.achievements(uid, signal), 'achievements') }),
  competitions: async (_uid, signal) => ({ competitions: list<Competition>(await platformApi.competitions(signal), 'competitions') }),
  tokenCosts: async (_uid, signal) => {
    const data = await platformApi.tokenCosts(signal);
    return { tokenPackages: list<TokenPackage>(data, 'packages'), tokenCosts: (data?.costs || {}) as Dict };
  },
  statsRequests: async (uid, signal) => ({ statsRequests: list<Dict>(await clubApi.statsRequests(uid, signal), 'requests') }),
  matchRequests: async (uid, signal) => {
    const [sent, received] = await Promise.all([clubApi.matchRequestsSent(uid, signal), clubApi.matchRequestsReceived(uid, signal)]);
    return { matchRequests: { sent: list<Dict>(sent, 'requests'), received: list<Dict>(received, 'requests') } };
  },
  squad: async (uid, signal) => ({ squad: list<SquadPlayer>(await clubApi.squad(uid, signal), 'squad', 'players') }),
  countries: async (_uid, signal) => ({ countries: list<Country>(await platformApi.countries(signal), 'countries') }),
};

export type LoadStatus = 'loading' | 'ready' | 'error';

export interface DashboardStore {
  data: DashboardData;
  status: LoadStatus;
  /** Sources that failed on their most recent load. */
  failed: Scope[];
  /** Sources still on their first load (the squad's season totals arrive after the rest). */
  pending: Scope[];
  /** Reload the given sources (all when omitted). Resolves with the sources that failed. */
  reload: (scopes?: Scope[]) => Promise<Scope[]>;
  /** Apply a local change after a successful server write. */
  patch: (patch: Patch) => void;
}

export function useClubDashboard(uid: string | null): DashboardStore {
  const [data, setData] = useState<DashboardData>(EMPTY);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [failed, setFailed] = useState<Scope[]>([]);
  const [pending, setPending] = useState<Scope[]>(ALL_SCOPES);
  const controllers = useRef(new Map<Scope, AbortController>());
  const alive = useRef(true);

  const patch = useCallback((change: Patch) => {
    setData((current) => ({ ...current, ...(typeof change === 'function' ? change(current) : change) }));
  }, []);

  const reload = useCallback(async (scopes: Scope[] = ALL_SCOPES): Promise<Scope[]> => {
    if (!uid) return [];
    const results = await Promise.all(scopes.map(async (scope): Promise<{ scope: Scope; ok: boolean }> => {
      // A newer request for the same source supersedes the one in flight.
      controllers.current.get(scope)?.abort();
      const controller = new AbortController();
      controllers.current.set(scope, controller);
      try {
        const change = await LOADERS[scope](uid, controller.signal);
        if (alive.current && !controller.signal.aborted) patch(change);
        return { scope, ok: true };
      } catch (error) {
        if (isAbortError(error) && controller.signal.aborted) return { scope, ok: true };
        if (isAuthError(error) && scope === 'profile') { redirectToLogin(); }
        return { scope, ok: false };
      } finally {
        if (controllers.current.get(scope) === controller) controllers.current.delete(scope);
        if (alive.current) setPending((current) => (current.includes(scope) ? current.filter((item) => item !== scope) : current));
      }
    }));
    const bad = results.filter((r) => !r.ok).map((r) => r.scope);
    if (alive.current) setFailed((previous) => [...previous.filter((scope) => !scopes.includes(scope)), ...bad]);
    return bad;
  }, [uid, patch]);

  // First load: the profile is mandatory, everything else degrades gracefully.
  // The squad (with season totals for every player) is the slowest source, so it never holds the page back.
  useEffect(() => {
    alive.current = true;
    if (!uid) return undefined;
    setStatus('loading');
    setPending(ALL_SCOPES);
    void reload(['squad']);
    reload(ALL_SCOPES.filter((scope) => scope !== 'squad')).then((bad) => { if (alive.current) setStatus(bad.includes('profile') ? 'error' : 'ready'); });
    return () => {
      alive.current = false;
      controllers.current.forEach((controller) => controller.abort());
      controllers.current.clear();
    };
  }, [uid, reload]);

  // Server push (lib/live.ts): a new alert, or any change that concerns this account, is on
  // screen at once. The timed refresh below stays as the fallback while the connection is down.
  useLiveChannel(uid && status === 'ready' ? uid : null, readSessionToken);
  useLiveRefresh(() => { void reload(POLL_SCOPES); }, { enabled: !!uid && status === 'ready', whileEditing: true });

  // Visibility-aware polling: paused while the page is hidden, immediate on return.
  useEffect(() => {
    if (!uid || status !== 'ready') return undefined;
    const tick = () => { if (!document.hidden) void reload(POLL_SCOPES); };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [uid, status, reload]);

  return { data, status, failed, pending, reload, patch };
}

/* ── Context shared with every tab ──────────────────────────── */
export interface MatchCentreRoute { view: MatchCentreView; matchId?: string; nonce: number; }

export interface DashboardContextValue extends DashboardStore {
  uid: string;
  toast: ToastFn;
  goTab: (tab: TabId, subTab?: string) => void;
  /** Sub-tab requested by the last goTab call, consumed by the target tab. */
  requestedSubTab: string | null;
  /** Open a Match Centre view (and, for the lineup, a specific match). */
  openMatchCentre: (view: MatchCentreView, matchId?: string) => void;
  matchCentreRoute: MatchCentreRoute;
  /** Opens the payment wizard; `resume` continues a payment started earlier. */
  openWizard: (kind: PaymentKind, resume?: PaymentResume) => void;
  logout: () => void;
}

export const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const value = useContext(DashboardContext);
  if (!value) throw new Error('useDashboard must be used inside the club dashboard.');
  return value;
}
