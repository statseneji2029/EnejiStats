// @ts-nocheck — composes the ported club Match Centre modules; see tabs/matchcentre/*.
/**
 * MatchCentreTab — the club's match operations: stats-tracking requests, match
 * requests with other clubs, the matchday squad & lineup manager and competitions.
 *
 * Club, token wallet, squad, stats requests and match requests come from the
 * shared dashboard store, so they stay in step with the other tabs and refresh
 * with its 30-second polling. Matches open for stats requests are loaded here.
 */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { apiCall } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import { useLiveRefresh } from '../lib/live';
import { useDashboard } from '../state/useClubDashboard';
import { CompetitionsTab } from './matchcentre/Competitions';
import { MatchRequestsTab } from './matchcentre/MatchRequests';
import { PlayerMatchAlerts, SquadStatsPanel, StatsTrackingTab } from './matchcentre/StatsTracking';
import MatchdayLineup from './matchcentre/lineup/MatchdayLineup';
import { OPS_KEYS, OPS_TABS, asList, clubLevelOf, dedupeBy } from './matchcentre/logic';
import { Tabs, TokenConfirmModal } from './matchcentre/ui';
import './matchcentre/matchcentre.css';

const STORE_SCOPES = ['tokens', 'transactions', 'matches', 'summary', 'fixtures', 'statsRequests', 'matchRequests', 'notifications', 'squad'];

export default function MatchCentreTab({ active }: { active: boolean }) {
  const { data, uid, toast, reload, patch, goTab, matchCentreRoute, openMatchCentre } = useDashboard();
  const { club, tokens, countries, squad, statsRequests, matchRequests, competitions } = data;
  const [confirmation, setConfirmation] = useState(null);
  const [question, setQuestion] = useState(null);
  const [tab, setTab] = useState(OPS_KEYS.includes(matchCentreRoute.view) ? matchCentreRoute.view : 'stats-tracking');
  // Matches confirmed by an accept response, kept in case a refreshed request list omits them.
  const [createdMatches, setCreatedMatches] = useState({});
  const [lineupMatch, setLineupMatch] = useState(matchCentreRoute.view === 'matchday-lineup' ? matchCentreRoute.matchId || '' : '');
  const [statsMatches, setStatsMatches] = useState([]);
  const [statsMatchesError, setStatsMatchesError] = useState('');
  const [statsIntent, setStatsIntent] = useState(null);
  const lastNonce = useRef(matchCentreRoute.nonce);

  const clubId = uid;
  const reloadStatsMatches = useCallback(() => {
    if (!clubId) return;
    apiCall(`/club/${clubId}/stats-request-matches`)
      .then((d) => { setStatsMatches(asList(d, 'matches')); setStatsMatchesError(''); })
      .catch((e) => setStatsMatchesError(e?.message || 'Could not load matches'));
  }, [clubId]);
  useEffect(() => { reloadStatsMatches(); }, [reloadStatsMatches, tab]);

  /* Same visibility-aware 30-second refresh the shared store uses: a match the other club has just accepted,
     or a squad the club has just saved, becomes requestable without a reload. */
  useEffect(() => {
    if (!active) return undefined;
    const tick = () => { if (!document.hidden) reloadStatsMatches(); };
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [active, reloadStatsMatches]);
  // An accepted match or a saved squad becomes requestable the moment it is stored.
  useLiveRefresh(() => { reloadStatsMatches(); }, { enabled: !!active, minGapMs: 2500, whileEditing: true });

  /* Another tab (Squad, Notifications, Profile) or an old link asked for a specific view. */
  useEffect(() => {
    if (matchCentreRoute.nonce === lastNonce.current) return;
    lastNonce.current = matchCentreRoute.nonce;
    if (!OPS_KEYS.includes(matchCentreRoute.view)) return;
    setTab(matchCentreRoute.view);
    setLineupMatch(matchCentreRoute.view === 'matchday-lineup' ? matchCentreRoute.matchId || '' : '');
  }, [matchCentreRoute]);

  /* Keep the address bar on the open view, so a refresh or a shared link lands on the same screen. */
  useEffect(() => {
    if (!active) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') !== 'match-centre') return;
    url.searchParams.set('view', tab);
    if (tab === 'matchday-lineup' && lineupMatch) url.searchParams.set('match_id', lineupMatch);
    else url.searchParams.delete('match_id');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [tab, lineupMatch, active]);

  const scrollTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const refresh = useCallback((scopes) => {
    const wanted = new Set((scopes || []).filter((scope) => STORE_SCOPES.includes(scope)));
    if (wanted.has('tokens')) wanted.add('transactions');
    if (wanted.has('matches')) wanted.add('summary');
    if (wanted.size) void reload([...wanted]);
  }, [reload]);

  const availableTokens = tokens.balance ?? 0; // reserved tokens have already left the balance

  const ctx = {
    club, clubId, toast, confirm: setConfirmation, ask: setQuestion, availableTokens,
    countries, squad, clubLevel: clubLevelOf(club), statsRequests, matchRequests,
    setMatchRequests: (update) => patch((current) => ({ matchRequests: typeof update === 'function' ? update(current.matchRequests) : update })),
    refresh,
    createdMatches, statsMatches, statsMatchesError, reloadStatsMatches, statsIntent,
    requestStats: (match, ids) => { setStatsIntent({ match, ids }); setTab('stats-tracking'); scrollTop(); },
    rememberMatch: (ref, match) => setCreatedMatches((m) => ({ ...m, [ref]: match })),
    openLineup: (id) => openMatchCentre('matchday-lineup', id || undefined),
    topUp: () => goTab('tokens'),
    scrollTop,
    addStatsRequest: (entry) => patch((current) => ({ statsRequests: dedupeBy([entry, ...current.statsRequests], (r) => r.reference_id) })),
    markStatsCancelled: (ref) => patch((current) => ({ statsRequests: current.statsRequests.map((x) => (x.reference_id === ref ? { ...x, status: 'Cancelled' } : x)) })),
  };

  return (
    <div class="cd-root">
      {confirmation ? <TokenConfirmModal data={confirmation} onCancel={() => setConfirmation(null)} /> : null}
      {question ? (
        <ConfirmDialog title={question.title} message={question.message} confirmLabel={question.confirmLabel} danger={question.danger} icon={question.icon}
          onConfirm={question.onConfirm} onCancel={() => setQuestion(null)} />
      ) : null}

      <Tabs tabs={OPS_TABS} active={tab} onChange={(key) => { setLineupMatch(''); setTab(key); }} />

      {active ? <PlayerMatchAlerts ctx={ctx} /> : null}
      <div hidden={tab !== 'stats-tracking'}><StatsTrackingTab ctx={ctx} /></div>
      <div hidden={tab !== 'match-requests'}><MatchRequestsTab ctx={ctx} /></div>
      <div hidden={tab !== 'competitions'}><CompetitionsTab ctx={ctx} competitions={competitions} /></div>
      {tab === 'matchday-lineup' ? (
        <div>
          <SquadStatsPanel ctx={ctx} matchId={lineupMatch} />
          <div class="note" style="background:#eff6ff;border-color:#bfdbfe;color:#1e40af;margin:0 0 0.75rem;">
            <i class="fas fa-circle-info" aria-hidden="true"></i> Matches appear here automatically once a request is accepted. Both clubs submit their squad and lineup independently against the same fixture.
          </div>
          <MatchdayLineup clubId={clubId} matchId={lineupMatch} toast={toast} />
        </div>
      ) : null}
    </div>
  );
}
