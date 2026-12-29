/** The matchday lineups both clubs submitted for an assignment's match (read-only for the officer). */
import { trackerApi } from '../../api';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import ModalDrawer from '../../components/ModalDrawer';
import { formatDateTime } from '../../lib/format';
import { useLoad } from '../../state/useLoad';
import type { Assignment, Side, TeamLineup } from '../../types';
import { fixtureLabel } from './logic';

export function TeamSheet({ lineup, name, side }: { lineup?: TeamLineup; name: string; side: Side }) {
  return (
    <section class={`dc-sheet dc-sheet--${side}`} aria-label={`${name} lineup`}>
      <header class="dc-sheet__head">
        <div><div class="dc-sheet__side">{side === 'home' ? 'Home' : 'Away'}</div><h4>{lineup?.club_name || name}</h4></div>
        {lineup ? <span class={`badge ${lineup.complete ? 'badge-green' : 'badge-yellow'}`}>{lineup.starters.length} starters{lineup.formation ? ` · ${lineup.formation}` : ''}</span> : <span class="badge badge-red">Not submitted</span>}
      </header>
      {!lineup ? <p class="dc-muted">This club has not submitted its matchday lineup yet. Goals, assists, cards and substitutions can only be credited to players once it does.</p> : (
        <>
          <div class="dc-sheet__label">Starting XI</div>
          <ol class="dc-sheet__list">
            {lineup.starters.map((p) => <li key={p.player_id}><span class="dc-shirt">{p.jersey_number || '–'}</span><span class="dc-sheet__name">{p.player_name}{p.player_id === lineup.captain_id ? ' (C)' : ''}</span><span class="dc-sheet__pos" title={p.out_of_position && p.registered_position ? `Registered as ${p.registered_position}` : undefined}>{p.position}{p.out_of_position ? ' *' : ''}</span></li>)}
          </ol>
          {lineup.starters.some((p) => p.out_of_position) ? <p class="dc-muted dc-sheet__foot">* Playing outside their registered position in this match.</p> : null}
          <div class="dc-sheet__label">Substitutes ({lineup.substitutes.length})</div>
          {lineup.substitutes.length ? (
            <ol class="dc-sheet__list">
              {lineup.substitutes.map((p) => <li key={p.player_id}><span class="dc-shirt dc-shirt--sub">{p.jersey_number || '–'}</span><span class="dc-sheet__name">{p.player_name}</span><span class="dc-sheet__pos dc-sheet__pos--bench">{p.registered_position || 'SUB'}</span></li>)}
            </ol>
          ) : <p class="dc-muted">No substitutes named.</p>}
          {lineup.submitted_at ? <p class="dc-muted dc-sheet__foot">Submitted {formatDateTime(lineup.submitted_at)} · revision {lineup.revision}</p> : null}
        </>
      )}
    </section>
  );
}

export default function LineupSheet({ assignment, onClose }: { assignment: Assignment; onClose: () => void }) {
  const context = useLoad((signal) => trackerApi.context(assignment.id, signal), [assignment.id]);
  const lineups = context.data?.lineups ?? {};
  return (
    <ModalDrawer title={<><i class="fas fa-people-group" aria-hidden="true"></i> Matchday Lineups · {fixtureLabel(assignment)}</>} onClose={onClose} width={860}>
      {context.loading && !context.data ? <EnejiLoader variant="inline" label="Loading lineups…" />
        : context.error && !context.data ? <EmptyState tone="error" title="The lineups could not be loaded" hint={context.error} onRetry={context.reload} />
        : (
          <>
            <div class="dc-sheets">
              <TeamSheet side="home" name={context.data?.match.home_team || assignment.homeTeam} lineup={lineups.home} />
              <TeamSheet side="away" name={context.data?.match.away_team || assignment.awayTeam} lineup={lineups.away} />
            </div>
            <div class="btn-row"><button type="button" class="btn btn-outline" onClick={context.reload}><i class="fas fa-rotate" aria-hidden="true"></i> Refresh</button><button type="button" class="btn btn-primary" onClick={onClose}>Close</button></div>
          </>
        )}
    </ModalDrawer>
  );
}
