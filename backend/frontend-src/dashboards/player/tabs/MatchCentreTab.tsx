// @ts-nocheck — composes the ported Match Centre modules; see tabs/matchcentre/*.
/**
 * MatchCentreTab — request match statistics, follow upcoming fixtures and
 * published squads, and review recent results.
 *
 * Player, token wallet, stats requests and results come from the shared
 * dashboard store, so they stay in step with the other tabs and refresh with
 * its 30-second polling; fixtures and matchday selections are loaded here.
 */
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { ApiError, playerApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ModalDrawer from '../components/ModalDrawer';
import { getPosGroup } from '../lib/format';
import { useLiveRefresh } from '../lib/live';
import { useDashboard } from '../state/usePlayerDashboard';
import { MatchdaySelectionModal } from './matchcentre/MatchdaySelectionModal';
import { ResultsCard } from './matchcentre/Results';
import { StatsRequestCard } from './matchcentre/StatsRequestCard';
import { UpcomingCard } from './matchcentre/Upcoming';
import { useDismissals, useMatchdaySelections, useNow } from './matchcentre/hooks';
import {
  Dir, PREFILL_KEY, asFixture, asList, buildUpcoming, dedupeBy, findLiveRequest, fixtureVenue, koOf, lc,
  playerClubName, plural, prefillPatch, refOf, windowState,
} from './matchcentre/logic';
import { TokenConfirmModal } from './matchcentre/ui';
import './matchcentre/matchcentre.css';

export default function MatchCentreTab({ active }: { active: boolean }) {
  const { data, uid, toast, reload, patch, failed, openWizard, requestedSubTab } = useDashboard();
  const { player, tokens, statsRequests, matchData } = data;
  const now = useNow();
  const [status, setStatus] = useState('loading');
  const [fixtures, setFixtures] = useState([]);
  const [countries, setCountries] = useState([]);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [prefill, setPrefill] = useState(null);

  const ready = status === 'ready';
  const availableTokens = (tokens?.balance ?? 0) - (tokens?.locked ?? 0);
  const [dismissed, dismiss] = useDismissals(uid);
  const [selectionRows, reloadSelections] = useMatchdaySelections(uid, ready);

  const loadFixtures = useCallback(
    () => playerApi.upcomingFixtures(uid).then((d) => setFixtures(asList(d, 'fixtures', 'upcoming_fixtures'))),
    [uid],
  );

  const refresh = useCallback((scopes) => {
    const shared = [];
    if (scopes.includes('tokens')) shared.push('tokens', 'transactions');
    if (scopes.includes('requests')) shared.push('statsRequests');
    if (scopes.includes('profile')) shared.push('profile');
    if (shared.length) void reload(shared);
    if (scopes.includes('fixtures')) loadFixtures().catch(() => { /* keep what we have */ });
    if (scopes.includes('selections')) reloadSelections();
  }, [reload, loadFixtures, reloadSelections]);

  const load = useCallback(async () => {
    setStatus('loading');
    Dir.countries().then(setCountries).catch(() => {});
    try { await loadFixtures(); }
    catch { setStatus('error'); return; }
    setStatus('ready');
  }, [loadFixtures]);

  useEffect(() => { void load(); }, [load]);

  /* Same visibility-aware 30-second refresh the shared store uses for the other tabs. */
  useEffect(() => {
    if (!active || !ready) return undefined;
    const tick = () => { if (!document.hidden) loadFixtures().catch(() => { /* keep what we have */ }); };
    tick();
    const timer = window.setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [active, ready, loadFixtures]);
  // A fixture that was created, moved or cancelled shows the moment it is stored.
  useLiveRefresh(() => { loadFixtures().catch(() => { /* keep what we have */ }); }, { enabled: active && ready, minGapMs: 2500, whileEditing: true });

  /* Squads the club has published for future kickoffs. */
  const selections = useMemo(() => selectionRows.map((s) => ({ ...asFixture(s), _ko: koOf(asFixture(s)) })).filter((s) => Number.isFinite(s._ko) && s._ko > now), [selectionRows, now]);
  const upcoming = useMemo(() => buildUpcoming(fixtures, selections, statsRequests, now), [fixtures, selections, statsRequests, now]);
  /* The squad announcement is hidden by default. It exists only for a match that is genuinely available to this player:
     published by the club, kickoff still ahead, request window not yet closed and no live stats request already made. */
  const availableSelections = useMemo(() => selections
    .filter((s) => !['closed', 'past'].includes(windowState(s.match_date, s.match_time, s.match_timezone, now).state) && !s.already_requested && !findLiveRequest(statsRequests, s))
    .sort((a, b) => a._ko - b._ko), [selections, statsRequests, now]);
  /* Dismissals are kept per window phase: "Maybe later" given before the request window opens
     must not suppress the announcement once the player can actually submit. */
  const dismissKey = (s) => `${s.match_id}${windowState(s.match_date, s.match_time, s.match_timezone, now).state === 'early' ? ':early' : ''}`;
  const popupSelection = active && ready && !confirmation && !cancelTarget ? availableSelections.find((s) => !dismissed[dismissKey(s)]) || null : null;
  const popupPending = availableSelections.length;

  const scrollToCard = (id) => setTimeout(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
  const loadIntoForm = (record, message) => {
    setPrefill({ nonce: Date.now() + Math.random(), patch: prefillPatch(record, player) });
    scrollToCard('mc-request-card');
    if (message) toast(message, 'success');
  };
  /** "Request stats" on an upcoming match carries its date, teams, side and venue into the request card. */
  const requestForItem = ({ fx }) => {
    const own = lc(playerClubName(player));
    const given = lc(fx.player_represents || fx.player_role);
    const role = given === 'away' || given === 'home' ? given : (own && lc(fx.away_team) === own ? 'away' : 'home');
    loadIntoForm({ ...fx, player_represents: role, venue_name: fx.venue_name || fixtureVenue(fx), venue_city: fx.venue_city || fx.city, venue_state: fx.venue_state || fx.state, venue_country: fx.venue_country || fx.country },
      'Match details loaded into the request form. Review and submit when ready.');
  };

  /* A fixture handed over by a matchday notification — ignored (and cleared) once its kickoff has passed. */
  useEffect(() => {
    if (!active || !ready || !player) return;
    let raw = null;
    try { raw = localStorage.getItem(PREFILL_KEY); localStorage.removeItem(PREFILL_KEY); } catch (e) { return; }
    if (!raw) return;
    try {
      const p = asFixture(JSON.parse(raw));
      const ko = koOf(p);
      if (Number.isFinite(ko) && ko <= Date.now()) { toast('That match has already been played, so its details were not loaded.', 'warning'); return; }
      loadIntoForm(p, 'Matchday selection loaded. Review the venue and contact details and submit within the permitted request window.');
    } catch (e) { /* malformed prefill is ignored */ }
  }, [active, ready, player, requestedSubTab]);

  const askCancel = (refId, cost) => {
    if (!refId) { toast('This request has no valid reference ID and cannot be cancelled from this screen.', 'error'); return; }
    setCancelTarget({ refId, cost });
  };
  const closeCancel = () => { if (!cancelling) setCancelTarget(null); };
  const cancelRequest = async (refId, tokenCost) => {
    setCancelling(true);
    try {
      const r = await playerApi.cancelStatsRequest(uid, refId);
      const refunded = r?.refunded ?? tokenCost ?? 0;
      patch((current) => ({ statsRequests: current.statsRequests.map((req) => (refOf(req) === refId ? { ...req, status: 'Cancelled' } : req)) }));
      refresh(['tokens']);
      toast(refunded > 0 ? `Request cancelled. ${refunded} token(s) refunded to your available balance.` : 'Request cancelled.', 'success', 5000);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Failed to cancel request', 'error');
      refresh(['tokens', 'requests']);   // a refusal usually means the request changed on the server
    } finally { setCancelling(false); setCancelTarget(null); }
  };

  if (status === 'loading') return <EnejiLoader label="Loading Match Centre…" />;
  if (status === 'error') {
    return <div class="pd-core"><div class="card"><EmptyState tone="error" icon="fa-cloud-bolt" title="Match Centre could not connect" hint="Check your connection and try again." onRetry={() => { void load(); }} /></div></div>;
  }

  const ctx = {
    player, uid, countries, availableTokens, now, statsRequests, prefill,
    toast, confirm: setConfirmation, refresh, scrollToCard,
    topUp: () => openWizard('TOKEN_PURCHASE'),
    addStatsRequest: (entry) => patch((current) => ({ statsRequests: dedupeBy([entry, ...current.statsRequests], (r) => r.reference_id) })),
  };

  /* The pd-core wrapper gives Match Centre the same cards, buttons and dialogs as the other tabs. */
  return (
    <div class="pd-core">
      {confirmation ? <TokenConfirmModal data={confirmation} onCancel={() => setConfirmation(null)} /> : null}
      {cancelTarget ? <ModalDrawer title={<><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Cancel this request?</>} onClose={closeCancel} width={480} labelId="pd-cancel-request-title">
        <p class="confirm-dialog__message">{cancelTarget.cost ? `The ${plural(cancelTarget.cost, 'token')} for this request will be refunded to your available balance immediately.` : 'This request will be cancelled.'}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-outline" onClick={closeCancel} disabled={cancelling}>Keep It</button>
          <button type="button" class="btn btn-danger" disabled={cancelling} onClick={() => { void cancelRequest(cancelTarget.refId, cancelTarget.cost); }}>
            {cancelling ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Working…</> : 'Yes, Cancel Request'}
          </button>
        </div>
      </ModalDrawer> : null}
      <StatsRequestCard ctx={ctx} />
      <div class="mc-duo">
        <UpcomingCard items={upcoming} now={now} onRequest={requestForItem} onCancel={askCancel} />
        <ResultsCard matches={matchData} posGroup={getPosGroup(player?.preferred_position || player?.preferredPosition)}
          failed={failed.includes('matches')} onRetry={() => { void reload(['matches']); }} />
      </div>
      {popupSelection ? <MatchdaySelectionModal key={popupSelection.match_id} sel={popupSelection} now={now} more={popupPending - 1}
        onDismiss={() => dismiss(dismissKey(popupSelection), popupSelection._ko)}
        onRequest={(s) => { dismiss(dismissKey(s), s._ko); loadIntoForm(s, 'Matchday fixture details loaded into the request form. Review and submit when ready.'); }} /> : null}
    </div>
  );
}
