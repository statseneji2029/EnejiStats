/** StatsPanel — approved season statistics of a player with the performance score. */
import { searchApi } from '../api';
import { LOWER_IS_BETTER, statLabel, statValue, toSummary } from '../lib/normalize';
import { useLoad } from '../state/useLoad';
import EmptyState from './EmptyState';
import { Loadable } from './ui';

export default function StatsPanel({ playerId }: { playerId: string }) {
  const stats = useLoad((signal) => searchApi.playerStats(playerId, signal).then(toSummary), [playerId]);
  return (
    <Loadable state={stats} label="Statistics">
      {(summary) => {
        const entries = Object.entries(summary.stats).filter(([key]) => !/(_id$|^id$)/.test(key));
        if (!summary.matches) return <EmptyState compact icon="fa-chart-simple" title="No approved match statistics yet" hint="Numbers appear once a data officer has tracked this player and a supervisor has approved the record." />;
        return (
          <>
            <div class="sc-row" style="border:0;padding-top:0;">
              <span class="sc-score" title="Performance score">{summary.score ? summary.score.toFixed(1) : '—'}</span>
              <span class="sc-row__main"><span class="sc-row__title">Performance score</span><span class="sc-muted">{summary.score
                ? `Average of ${summary.ratedMatches || summary.matches} fully tracked match${(summary.ratedMatches || summary.matches) === 1 ? '' : 'es'}, weighted for the player's position.`
                : 'Not published: a score needs a match in which at least 11 players of each team were tracked.'}</span></span>
            </div>
            <dl class="sc-facts">
              {entries.map(([key, value]) => (
                <div key={key} title={LOWER_IS_BETTER.test(key) ? 'Lower is better' : undefined}><dt>{statLabel(key)}</dt><dd>{statValue(value)}</dd></div>
              ))}
            </dl>
          </>
        );
      }}
    </Loadable>
  );
}
