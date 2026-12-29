/** PlayerDetailModal — a rostered player's profile facts and season statistics from the server. */
import { matchPositionText } from '../lib/positions';
import PlayerInsights from './PlayerInsights';
import { rosterApi } from '../api';
import { formatDate, text, titleCase } from '../lib/format';
import { ageHidden, ageOf, contractMeta, contractWindow, locationOf, money } from '../lib/players';
import { useLoad } from '../state/useLoad';
import type { AgentPlayer, Dict } from '../types';
import EmptyState from './EmptyState';
import ModalDrawer from './ModalDrawer';
import { Avatar, KV, Loadable, Tag } from './ui';

const SUMMARY_FIELDS: [string, string][] = [
  ['matches_played', 'Matches'], ['matches_started', 'Starts'], ['minutes_played', 'Minutes'], ['goals', 'Goals'],
  ['assists', 'Assists'], ['average_rating', 'Avg rating'], ['yellow_cards', 'Yellow cards'], ['red_cards', 'Red cards'],
];

export default function PlayerDetailModal({ player, onClose }: { player: AgentPlayer; onClose: () => void }) {
  const stats = useLoad<Dict>((signal) => rosterApi.stats(player.id, signal), [player.id]);
  const meta = contractMeta(player.contractStatus);
  const age = ageOf(player);
  return (
    <ModalDrawer title="Player details" onClose={onClose} width={640} labelId="ag-player">
      <div class="ag-detail-head">
        <Avatar name={player.name || 'Player'} photo={player.photoUrl} size={72} />
        <div>
          <h4>{player.name || 'Unnamed player'}</h4>
          <div class="ag-chips"><Tag tone={meta.tone} icon={meta.icon}>{meta.label}</Tag>{player.position ? <span class="ag-chip ag-chip--pos">{player.position}</span> : null}</div>
          <div class="ag-muted ag-mono">{player.id}</div>
        </div>
      </div>
      <KV rows={[
        ['Club', text(player.club)], ['Level', text(player.category)], ['Nationality', text(player.nationality)],
        ['Date of birth', ageHidden(player) ? `Hidden by player${player.age_range ? ` (age range ${player.age_range})` : ''}` : player.dob ? `${formatDate(player.dob)}${age !== null ? ` (${age})` : ''}` : ''],
        ['Location', locationOf(player)], ['Preferred foot', titleCase(player.preferredFoot)],
        ['Height', player.height ? `${player.height} cm` : ''], ['Weight', player.weight ? `${player.weight} kg` : ''],
        ['Market value', money(player.marketValue)], ['Contract', contractWindow(player.contract)],
      ]} />
      <h3 class="ag-sub">Season statistics</h3>
      <Loadable state={stats} label="Statistics">
        {(data) => {
          const summary: Dict = data.summary || {};
          const matches: Dict[] = data.matches || data.match_data || [];
          if (!Number(summary.matches_played) && !matches.length) return <EmptyState compact icon="fa-chart-simple" title="No tracked matches yet" hint="Statistics appear here once a data officer has tracked this player." />;
          return (
            <>
              <dl class="ag-facts">
                {SUMMARY_FIELDS.filter(([key]) => summary[key] !== undefined && summary[key] !== null).map(([key, label]) => (
                  <div key={key}><dt>{label}</dt><dd>{typeof summary[key] === 'number' && !Number.isInteger(summary[key]) ? summary[key].toFixed(1) : String(summary[key])}</dd></div>
                ))}
              </dl>
              {matches.length ? (
                <ul class="ag-list ag-match-list">
                  {matches.slice(0, 20).map((match, index) => (
                    <li key={match.match_id || match._id || index}>
                      <span class="ag-list__main">
                        <strong>{text(match.opponent) ? `vs ${match.opponent}` : [text(match.home_team), text(match.away_team)].filter(Boolean).join(' v ') || 'Match'}</strong>
                        <span>{[formatDate(match.match_date || match.date), text(match.competition || match.match_type)].filter(Boolean).join(' · ')}</span>
                      </span>
                      {matchPositionText(match) ? <span class="ag-chip ag-chip--pos" title="Position played: start position, then any position moved to">{matchPositionText(match)}</span> : null}
                      <span class="ag-chip">{Number(match.goals) || 0} G · {Number(match.assists) || 0} A{match.rating || match.performance_score ? ` · ${Number(match.rating || match.performance_score).toFixed(1)}` : ''}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          );
        }}
      </Loadable>
      <PlayerInsights playerId={player.id} playerName={player.name || undefined} />
    </ModalDrawer>
  );
}
