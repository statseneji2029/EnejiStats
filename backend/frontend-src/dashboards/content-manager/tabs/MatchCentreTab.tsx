// @ts-nocheck — composes the Match Centre modules; see tabs/matchcentre/*.
/**
 * MatchCentreTab — request match statistics for managed players and their clubs,
 * act on matches the clubs have linked to those players, and follow every request.
 *
 * Players, clubs, requests and linked matches come from the shared dashboard store,
 * so they stay in step with the other tabs and refresh with its polling.
 */
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../api';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import SubTabs from '../components/SubTabs';
import { useDashboard } from '../state/useContentManager';
import { ClubRequestCard } from './matchcentre/ClubRequestCard';
import { PlayerRequestCard } from './matchcentre/PlayerRequestCard';
import { RequestHistory } from './matchcentre/RequestHistory';
import { useNow } from './matchcentre/hooks';
import { Dir, groupLinkedMatches, linkedMatchAvailable, plural, refOf } from './matchcentre/logic';
import { TokenConfirmModal } from './matchcentre/ui';
import LinkedMatchList from './shared/LinkedMatchList';

const OPEN = ['pending', 'submitted', 'under review', 'under_review', 'assigned', 'in progress', 'in_progress'];

export default function MatchCentreTab() {
  const { data, toast, reload, patch, failed, goTab, requestedView, intent, requestStats } = useDashboard();
  const now = useNow();
  const [view, setView] = useState('player');
  const [countries, setCountries] = useState([]);
  const [confirmation, setConfirmation] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => { Dir.countries().then(setCountries).catch(() => { /* the venue form still accepts typed locations */ }); }, []);
  useEffect(() => { if (requestedView) setView(requestedView.view); }, [requestedView?.nonce]);

  const groups = useMemo(() => groupLinkedMatches(data.linkedMatches, data.requests, now), [data.linkedMatches, data.requests, now]);
  const waiting = groups.filter(linkedMatchAvailable).length;
  const openCount = data.requests.filter((r) => OPEN.includes(String(r.status || 'pending').toLowerCase())).length;

  const scrollToCard = (id) => setTimeout(() => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
  const refresh = useCallback(() => { void reload(['requests', 'players', 'linkedMatches', 'clubs']); }, [reload]);
  const afterSubmit = (allDone) => {
    refresh();
    if (allDone) { setView('history'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };

  const closeCancel = () => { if (!cancelling) setCancelTarget(null); };
  const cancelRequest = async (r) => {
    const ref = refOf(r);
    setCancelling(true);
    try {
      const res = await cmApi.cancelRequest(ref);
      const refunded = Number(res?.refunded) || 0;
      patch((current) => ({ requests: current.requests.map((row) => (refOf(row) === ref ? { ...row, status: 'Cancelled' } : row)) }));
      const wallet = r.request_kind === 'club' ? "the club's wallet" : "the player's wallet";
      toast(refunded > 0 ? `Request cancelled. ${plural(refunded, 'token')} returned to ${wallet}.` : 'Request cancelled.', 'success', 5000);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'The request could not be cancelled.', 'error', 6000);
    } finally { setCancelling(false); setCancelTarget(null); refresh(); }
  };

  const base = { manager: data.manager, countries, requests: data.requests, toast, confirm: setConfirmation, now, refresh, afterSubmit, scrollToCard };

  return (
    <div>
      {confirmation ? <TokenConfirmModal data={confirmation} onCancel={() => setConfirmation(null)} /> : null}
      {cancelTarget ? <ModalDrawer title={<><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Cancel this request?</>} onClose={closeCancel} width={480} labelId="cm-cancel-request-title">
        <p class="confirm-dialog__message">
          {cancelTarget.home_team} vs {cancelTarget.away_team} — {cancelTarget.request_kind === 'club' ? (cancelTarget.club_name || 'club request') : (cancelTarget.player_name || 'player request')}.{' '}
          {Number(cancelTarget.token_cost) > 0
            ? `The ${plural(Number(cancelTarget.token_cost), 'token')} for this request go back to ${cancelTarget.request_kind === 'club' ? "the club's" : "the player's"} wallet immediately.`
            : 'This request will be cancelled.'}
        </p>
        <div class="btn-row">
          <button type="button" class="btn btn-outline" onClick={closeCancel} disabled={cancelling}>Keep it</button>
          <button type="button" class="btn btn-danger" disabled={cancelling} onClick={() => { void cancelRequest(cancelTarget); }}>
            {cancelling ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Working…</> : 'Yes, cancel request'}
          </button>
        </div>
      </ModalDrawer> : null}

      <div class="card cm-banner">
        <div>
          <div class="cm-banner__title"><i class="fas fa-futbol" aria-hidden="true"></i> Match Centre</div>
          <div class="cm-banner__text">Request professional match statistics for your players and their clubs. Every request uses the same match reference as the player and club dashboards, so a match is never requested twice.</div>
        </div>
        {waiting ? <button type="button" class="btn cm-banner__btn" onClick={() => setView('linked')}><i class="fas fa-bell" aria-hidden="true"></i> {plural(waiting, 'linked match')} waiting</button> : null}
      </div>

      <SubTabs label="Match Centre sections" maxWidth={760} active={view} onChange={setView} items={[
        { id: 'player', label: 'Player request', icon: 'fa-user-plus' },
        { id: 'club', label: 'Club request', icon: 'fa-shield-halved' },
        { id: 'linked', label: 'Linked matches', icon: 'fa-link', badge: waiting, badgeTone: 'amber' },
        { id: 'history', label: 'Request history', icon: 'fa-clock-rotate-left', badge: openCount, badgeTone: 'red' },
      ]} />

      {/* Forms stay mounted so nothing typed is lost when switching sections. */}
      <div hidden={view !== 'player'}>
        <PlayerRequestCard ctx={{ ...base, players: data.players, intent, findPlayers: () => goTab('discover') }} />
      </div>
      <div hidden={view !== 'club'}>
        <ClubRequestCard ctx={{ ...base, clubs: data.clubs, clubsFailed: failed.includes('clubs') }} />
      </div>
      {view === 'linked' ? (
        <section class="card" aria-labelledby="cm-title-linked">
          <div class="card-title"><span id="cm-title-linked"><i class="fas fa-link"></i> Matches Linked to Your Players</span><span class="count-pill">{groups.length}</span></div>
          <div class="mc-sub">Upcoming matches where a club has named one of your players in its matchday squad or lineup. One click loads the match and its players into the request form.</div>
          {failed.includes('linkedMatches') && !groups.length
            ? <EmptyState tone="error" icon="fa-cloud-bolt" title="Linked matches could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['linkedMatches']); }} />
            : groups.length
              ? <LinkedMatchList groups={groups} now={now} onRequest={(group) => requestStats(group.open.map((p) => p.player_id), { ...group.fx, players: group.open }, 'Match details loaded into the request form. Review and submit when ready.')} />
              : <EmptyState icon="fa-calendar-xmark" title="No upcoming matches are linked to your players" hint="When a club names one of your players in a matchday squad or lineup, the match appears here automatically." />}
        </section>
      ) : null}
      {view === 'history' ? <RequestHistory requests={data.requests} failed={failed.includes('requests')} onRetry={() => { void reload(['requests']); }}
        onCancel={setCancelTarget} onNew={() => setView('player')} /> : null}
    </div>
  );
}
