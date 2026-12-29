// @ts-nocheck — renders the grouped linked matches produced by tabs/matchcentre/logic.ts.
/**
 * LinkedMatchesModal — the "your players have been named for a match" notice.
 *
 * Opens by itself only while a linked match still has an uncovered player and
 * its request window has not closed; it can also be opened from any tab to see
 * every upcoming linked match. Nothing is requested from here: the button
 * loads the match into the stats request form.
 */
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import { plural } from '../../lib/format';
import { WINDOW_MAX_H, WINDOW_MIN_H } from '../matchcentre/logic';
import LinkedMatchList from './LinkedMatchList';

export default function LinkedMatchesModal({ groups, now, announcement, failed, onRetry, onClose, onRequest }) {
  const uncovered = new Set(groups.flatMap((g) => g.open.map((p) => p.player_id))).size;
  const waiting = groups.filter((g) => g.open.length > 0).length;
  return (
    <ModalDrawer title={<><i class="fas fa-link" aria-hidden="true"></i> Matches linked to your players</>} onClose={onClose} width={720} labelId="cm-linked-title">
      {groups.length ? (
        <div class={`cm-notice-bar${waiting ? '' : ' cm-notice-bar--calm'}`} role="status">
          <span class="cm-notice-bar__icon" aria-hidden="true"><i class={`fas ${waiting ? 'fa-bell' : 'fa-circle-check'}`}></i></span>
          <span>
            <strong>{waiting
              ? `${plural(waiting, 'upcoming match')} ${waiting === 1 ? 'is' : 'are'} waiting for a stats request — ${plural(uncovered, 'player')} not yet covered.`
              : 'Every linked player is already covered for the matches below.'}</strong>
            <small>Clubs named your players in these matchday squads. Requesting is optional, is paid from each player's own tokens and can be submitted from {WINDOW_MAX_H} down to {WINDOW_MIN_H} hours before kickoff.</small>
          </span>
        </div>
      ) : null}
      {failed && !groups.length
        ? <EmptyState tone="error" icon="fa-cloud-bolt" title="Linked matches could not be loaded" hint="Check your connection and try again." onRetry={onRetry} />
        : groups.length
          ? <LinkedMatchList groups={groups} now={now} onRequest={onRequest} />
          : <EmptyState icon="fa-calendar-xmark" title="No upcoming matches are linked to your players" hint="When a club names one of your players in a matchday squad or lineup, the match appears here automatically." />}
      <div class="btn-row" style="justify-content:flex-end;margin-top:1rem;">
        <button type="button" class="btn btn-outline" data-autofocus={groups.length ? undefined : true} onClick={onClose}>{announcement ? 'Maybe later' : 'Close'}</button>
      </div>
    </ModalDrawer>
  );
}
