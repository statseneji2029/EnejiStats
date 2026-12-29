/**
 * Player dashboard data store.
 *
 * Loads every data source the dashboard shows from the live FastAPI
 * endpoints, keeps them fresh with visibility-aware polling, and reports
 * exactly which sources failed so the UI can say so instead of inventing data.
 */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError, isAuthError, platformApi, playerApi, redirectToLogin, readSessionToken } from '../api';
import { useLiveChannel, useLiveRefresh } from '../lib/live';
import { normalizeAchievements } from '../lib/format';
import type {
  Achievement, AgentContract, ClubHistoryEntry, Competition, ContactCard, ContentManagerContract, MatchRecord, PaymentKind,
  Player, PlayerNotification, StatBlock, StatsDues, StatsRequest, StatsSummary, TabId, ToastFn, TokenPackage, TokenWallet, Transaction, YouTubeVideo,
} from '../types';
import type { PaymentResume } from '../components/PaymentWizard';

export interface DashboardData {
  player: Player | null;
  tokens: TokenWallet;
  transactions: Transaction[];
  seasonStats: StatBlock;
  summaryStats: StatsSummary;
  matchData: MatchRecord[];
  notifications: PlayerNotification[];
  activeContract: AgentContract | null;
  contractRequests: AgentContract[];
  contractHistory: AgentContract[];
  contentManagerContracts: ContentManagerContract[];
  achievements: Achievement[];
  ytVideos: YouTubeVideo[];
  statsRequests: StatsRequest[];
  competitions: Competition[];
  appliedCompetitionIds: string[];
  contactCard: ContactCard | null;
  clubHistory: ClubHistoryEntry[];
  tokenPackages: TokenPackage[];
  statsDues: StatsDues;
}

export type Scope =
  | 'profile' | 'stats' | 'matches' | 'tokens' | 'transactions' | 'notifications' | 'contracts' | 'contentManagerContracts'
  | 'achievements' | 'contactCard' | 'tokenCosts' | 'competitions' | 'applications' | 'statsRequests' | 'statsDues' | 'clubHistory';

export const SCOPE_LABELS: Record<Scope, string> = {
  profile: 'profile', stats: 'season statistics', matches: 'match history', tokens: 'token balance', transactions: 'transactions',
  notifications: 'notifications', contracts: 'agent contracts', contentManagerContracts: 'content manager agreements',
  achievements: 'achievements', contactCard: 'contact card', tokenCosts: 'token packages', competitions: 'competitions',
  applications: 'competition applications', statsRequests: 'stats requests', statsDues: 'locked stats', clubHistory: 'club history',
};

const ALL_SCOPES = Object.keys(SCOPE_LABELS) as Scope[];
/** Refreshed every 30 seconds while the tab is visible. */
const POLL_SCOPES: Scope[] = ['notifications', 'contracts', 'contentManagerContracts', 'achievements', 'statsRequests', 'statsDues', 'tokens', 'transactions', 'matches'];
const POLL_MS = 30000;

const EMPTY: DashboardData = {
  player: null, tokens: { balance: 0, locked: 0 }, transactions: [], seasonStats: {}, summaryStats: {}, matchData: [],
  notifications: [], activeContract: null, contractRequests: [], contractHistory: [], contentManagerContracts: [],
  achievements: [], ytVideos: [], statsRequests: [], competitions: [], appliedCompetitionIds: [], contactCard: null,
  clubHistory: [], tokenPackages: [], statsDues: { dues: [], available: 0, auto_charge: true },
};

const list = <T,>(value: unknown, ...keys: string[]): T[] => {
  if (Array.isArray(value)) return value as T[];
  const record = (value ?? {}) as Record<string, unknown>;
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as T[];
  return [];
};

type Patch = Partial<DashboardData> | ((current: DashboardData) => Partial<DashboardData>);

const LOADERS: Record<Scope, (uid: string, signal: AbortSignal) => Promise<Patch>> = {
  profile: async (uid, signal) => {
    const envelope = await playerApi.profile(uid, signal);
    const player = (envelope.player && typeof envelope.player === 'object' ? envelope.player : envelope) as Player;
    return { player, ytVideos: Array.isArray(player.youtube_videos) ? player.youtube_videos : [] };
  },
  stats: async (uid, signal) => {
    const data = await playerApi.statsSummary(uid, signal);
    const matches = list<MatchRecord>(data, 'matchData', 'match_data', 'matches');
    return (current) => ({
      seasonStats: data.seasonStats || data.season_stats || {},
      summaryStats: data.summary || {},
      matchData: current.matchData.length ? current.matchData : matches,
    });
  },
  matches: async (uid, signal) => {
    const matches = list<MatchRecord>(await playerApi.matches(uid, signal), 'matches', 'match_data');
    return (current) => ({ matchData: matches.length ? matches : current.matchData });
  },
  tokens: async (uid, signal) => {
    const wallet = await playerApi.tokens(uid, signal);
    return { tokens: { ...wallet, balance: Number(wallet?.balance ?? 0), locked: Number(wallet?.locked ?? 0) } };
  },
  transactions: async (uid, signal) => ({ transactions: list<Transaction>(await playerApi.transactions(uid, signal), 'transactions') }),
  notifications: async (uid, signal) => ({ notifications: list<PlayerNotification>(await playerApi.notifications(uid, signal), 'notifications') }),
  contracts: async (uid, signal) => {
    const data = await playerApi.contracts(uid, signal);
    return { activeContract: data.active_contract || null, contractRequests: data.contract_requests || [], contractHistory: data.contract_history || [] };
  },
  contentManagerContracts: async (uid, signal) => ({ contentManagerContracts: list<ContentManagerContract>(await playerApi.contentManagerContracts(uid, signal), 'contracts') }),
  achievements: async (uid, signal) => ({ achievements: normalizeAchievements(list(await playerApi.achievements(uid, signal), 'achievements')) }),
  contactCard: async (uid, signal) => {
    const data = await playerApi.contactCard(uid, signal);
    return { contactCard: data?.contact_card || data || null };
  },
  tokenCosts: async (_uid, signal) => ({ tokenPackages: list<TokenPackage>(await platformApi.tokenCosts(signal), 'packages') }),
  competitions: async (_uid, signal) => ({ competitions: list<Competition>(await platformApi.competitions(signal), 'competitions') }),
  applications: async (uid, signal) => ({ appliedCompetitionIds: list<string>(await playerApi.competitionApplications(uid, signal), 'competition_ids').map(String) }),
  statsRequests: async (uid, signal) => ({ statsRequests: list<StatsRequest>(await playerApi.statsRequests(uid, signal), 'requests', 'stats_requests') }),
  statsDues: async (uid, signal) => ({ statsDues: await playerApi.statsDues(uid, signal) }),
  clubHistory: async (uid, signal) => ({ clubHistory: list<ClubHistoryEntry>(await playerApi.clubHistory(uid, signal), 'club_history') }),
};

export type LoadStatus = 'loading' | 'ready' | 'error';

export interface DashboardStore {
  data: DashboardData;
  status: LoadStatus;
  /** Sources that failed on their most recent load. */
  failed: Scope[];
  /** Reload the given sources (all when omitted). Resolves with the sources that failed. */
  reload: (scopes?: Scope[]) => Promise<Scope[]>;
  /** Apply a local change after a successful server write. */
  patch: (patch: Patch) => void;
}

export function usePlayerDashboard(uid: string | null): DashboardStore {
  const [data, setData] = useState<DashboardData>(EMPTY);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [failed, setFailed] = useState<Scope[]>([]);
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
      }
    }));
    const bad = results.filter((r) => !r.ok).map((r) => r.scope);
    if (alive.current) setFailed((previous) => [...previous.filter((scope) => !scopes.includes(scope)), ...bad]);
    return bad;
  }, [uid, patch]);

  // First load: the profile is mandatory, everything else degrades gracefully.
  useEffect(() => {
    alive.current = true;
    if (!uid) return undefined;
    setStatus('loading');
    reload().then((bad) => { if (alive.current) setStatus(bad.includes('profile') ? 'error' : 'ready'); });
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

  // Visibility-aware polling: paused while the tab is hidden, immediate on return.
  useEffect(() => {
    if (!uid || status !== 'ready') return undefined;
    const tick = () => { if (!document.hidden) void reload(POLL_SCOPES); };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [uid, status, reload]);

  // Another tab on this device saved profile changes (e.g. a DCO edit): fetch the saved version.
  useEffect(() => {
    if (!uid) return undefined;
    const onStorage = (event: StorageEvent) => {
      if (event.key?.startsWith('enejistats-profile-update:') && event.newValue) void reload(['profile', 'achievements']);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [uid, reload]);

  return { data, status, failed, reload, patch };
}

/* ── Context shared with every tab ──────────────────────────── */
export interface DashboardContextValue extends DashboardStore {
  uid: string;
  toast: ToastFn;
  goTab: (tab: TabId, subTab?: string) => void;
  /** Sub-tab requested by the last goTab call, consumed by the target tab. */
  requestedSubTab: string | null;
  /** Opens the payment wizard; `resume` continues a payment started earlier. */
  openWizard: (kind: PaymentKind, resume?: PaymentResume) => void;
  logout: () => void;
}

export const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard(): DashboardContextValue {
  const value = useContext(DashboardContext);
  if (!value) throw new Error('useDashboard must be used inside the player dashboard.');
  return value;
}
