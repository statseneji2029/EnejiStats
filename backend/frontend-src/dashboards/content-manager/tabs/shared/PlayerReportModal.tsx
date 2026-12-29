/**
 * PlayerReportModal — a read-only view of a player's recorded match statistics.
 * Figures come from GET /content-manager/players/{id}/stats; nothing is edited here.
 */
import PlayerInsights from '../../components/PlayerInsights';
import { matchPositionText, profilePositions } from '../../lib/positions';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../../api';
import Avatar from '../../components/Avatar';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import ModalDrawer from '../../components/ModalDrawer';
import { first, fmtDate, titleCase } from '../../lib/format';
import type { Dict, PlayerStatsMatch } from '../../types';
import { matchFacts, statOf } from './stats';

export default function PlayerReportModal({ player, onClose }: { player: Dict; onClose: () => void }) {
  const playerId = String(player.player_id || player.id || player.user_id || '');
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'error'; matches: PlayerStatsMatch[]; message?: string }>({ status: 'loading', matches: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!playerId) { setState({ status: 'error', matches: [], message: 'This player has no valid player ID.' }); return undefined; }
    const controller = new AbortController();
    setState({ status: 'loading', matches: [] });
    cmApi.playerStats(playerId, 50, controller.signal)
      .then((r) => setState({ status: 'ready', matches: Array.isArray(r?.matches) ? r.matches : [] }))
      .catch((error) => { if (!controller.signal.aborted) setState({ status: 'error', matches: [], message: error instanceof ApiError ? error.message : 'The statistics could not be loaded.' }); });
    return () => controller.abort();
  }, [playerId, attempt]);

  const summary = useMemo(() => {
    const rows = state.matches;
    const ratings = rows.map((m) => Number(first(m.performance_score, m.player?.performance_score))).filter((n) => Number.isFinite(n) && n > 0);
    return {
      matches: rows.length,
      goals: rows.reduce((n, m) => n + Number(statOf(m, 'goals', 'total_goals') || 0), 0),
      assists: rows.reduce((n, m) => n + Number(statOf(m, 'assists', 'total_assists') || 0), 0),
      rating: ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '—',
    };
  }, [state.matches]);

  const name = String(player.name || player.full_name || 'Player');
  return (
    <ModalDrawer title={<><i class="fas fa-file-lines" aria-hidden="true"></i> Player report</>} onClose={onClose} width={680} labelId="cm-report-title">
      <div class="cm-person">
        <Avatar name={name} src={player.photo_url || player.photoUrl} size={56} />
        <div>
          <div class="cm-person__name">{name}</div>
          <div class="cm-person__meta">{[player.club || player.current_club || 'Unattached', profilePositions(player).display, titleCase(player.playing_category || player.level || '')].filter(Boolean).join(' · ')}</div>
          <div class="cm-person__id">{playerId}</div>
        </div>
      </div>
      <div class="note note-blue"><i class="fas fa-lock" aria-hidden="true"></i> Read-only. Match statistics are recorded by EnejiStats data officers and cannot be edited from this dashboard.</div>

      {state.status === 'loading' ? <EnejiLoader variant="inline" label="Loading recorded statistics…" /> : null}
      {state.status === 'error' ? <EmptyState tone="error" title="The report could not be loaded" hint={state.message} onRetry={() => setAttempt((n) => n + 1)} /> : null}
      {state.status === 'ready' ? (
        <>
          <div class="cm-metrics cm-metrics--compact">
            {[['Matches', summary.matches], ['Goals', summary.goals], ['Assists', summary.assists], ['Average rating', summary.rating]].map(([label, value]) => (
              <div key={label} class="cm-metric"><div class="cm-metric__value">{value}</div><div class="cm-metric__label">{label}</div></div>
            ))}
          </div>
          {state.matches.length ? (
            <div class="table-scroll" tabIndex={0} role="region" aria-label="Recorded matches">
              <table class="stats-table" style="width:100%;">
                <caption class="sr-only">Recorded matches for {name}</caption>
                <thead><tr><th scope="col">Match</th><th scope="col">Date</th><th scope="col">Position</th><th scope="col">Goals</th><th scope="col">Assists</th><th scope="col">Minutes</th><th scope="col">Rating</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  {state.matches.slice(0, 20).map((m) => {
                    const facts = matchFacts(m);
                    return (
                      <tr key={m.submission_id}>
                        <td><strong>{facts.home} {facts.score} {facts.away}</strong>{facts.competition ? <div class="pd-muted">{facts.competition}</div> : null}</td>
                        <td style="white-space:nowrap;">{fmtDate(facts.date)}</td>
                        <td style="white-space:nowrap;" title="Position started in, then any position moved to during the match">{matchPositionText({ ...(m.player || {}), ...m }) || '—'}</td>
                        <td>{statOf(m, 'goals', 'total_goals') || 0}</td>
                        <td>{statOf(m, 'assists', 'total_assists') || 0}</td>
                        <td>{facts.minutes || '—'}</td>
                        <td>{facts.rating}</td>
                        <td><span class="badge badge-gray">{titleCase(m.status || 'recorded')}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon="fa-chart-simple" title="No match statistics recorded yet" hint="Statistics appear here after a tracked match has been submitted by a data officer." />}
          {state.matches.length ? <PlayerInsights playerId={playerId} playerName={name} /> : null}
        </>
      ) : null}
    </ModalDrawer>
  );
}
