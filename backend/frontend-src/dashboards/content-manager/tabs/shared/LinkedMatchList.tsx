// @ts-nocheck — renders the grouped linked matches produced by tabs/matchcentre/logic.ts.
/**
 * LinkedMatchList — upcoming matches a club has linked to managed players
 * (matchday squad or submitted lineup), one card per match, with a button that
 * loads the match and its uncovered players into the stats request form.
 */
import Avatar from '../../components/Avatar';
import { fmtDate, plural, titleCase } from '../../lib/format';
import { fixtureLocation, fixtureVenue, windowChip } from '../matchcentre/logic';
import Countdown from '../../components/Countdown';

const ROLE_LABELS = { starter: 'Starting XI', substitute: 'Substitute' };

export function LinkedMatchCard({ group, now, onRequest }) {
  const { fx, players, open, window: w } = group;
  const chip = windowChip(w, now);
  const closed = ['closed', 'past'].includes(w.state);
  const venue = fixtureVenue(fx);
  const location = fixtureLocation(fx);
  const side = String(fx.player_represents || '').toLowerCase() === 'away' ? 'Away' : 'Home';
  const ownClub = fx.club_name || (side === 'Away' ? fx.away_team : fx.home_team);
  return (
    <article class="cm-linked" aria-label={`${fx.home_team} versus ${fx.away_team}`}>
      <header class="cm-linked__head">
        <div class="cm-linked__teams">{fx.home_team || 'Home team'} <span>vs</span> {fx.away_team || 'Away team'}</div>
        <span class={`chip chip-${chip.tone}`}><i class={`fas ${chip.icon}`} aria-hidden="true"></i> {chip.text}</span>
      </header>
      {w.state === 'open' ? <div class="countdown-row"><Countdown to={w.closesAt} label="Request window closes in" doneLabel="Request window closed" title="The request window" detail="After this the request window closes: an officer has to be assigned and answer before kick-off, so tracking can no longer be requested for this match." /></div> : null}
      {w.state === 'early' ? <div class="countdown-row"><Countdown to={w.opensAt} label="Requests open in" doneLabel="Request window open" title="The request window" detail="Stats tracking can only be requested inside the request window before kick-off. The form unlocks by itself when the window opens." /></div> : null}
      <div class="fixture-meta">
        <span><i class="fas fa-calendar" aria-hidden="true"></i> {fmtDate(fx.match_date)}</span>
        {fx.match_time ? <span><i class="fas fa-clock" aria-hidden="true"></i> {fx.match_time} ({fx.match_timezone})</span> : null}
        {fx.competition || fx.match_type ? <span><i class="fas fa-trophy" aria-hidden="true"></i> {fx.competition || fx.match_type}</span> : null}
        {ownClub ? <span><i class="fas fa-shield-halved" aria-hidden="true"></i> {ownClub} · {side}</span> : null}
        {venue ? <span class="fixture-line"><i class="fas fa-map-pin" aria-hidden="true"></i> <strong>Venue:</strong> {venue}{location ? ` · ${location}` : ''}</span> : null}
      </div>
      <ul class="cm-linked__players">
        {players.map((p) => (
          <li key={p.player_id} class={p.requested ? 'is-covered' : ''}>
            <Avatar name={p.name} src={p.photo} size={34} />
            <span class="cm-linked__player">
              <strong>{p.name}</strong>
              <small>{[p.position, ROLE_LABELS[p.squad_role] || 'Matchday squad'].filter(Boolean).join(' · ')}</small>
            </span>
            {p.requested
              ? <span class="chip chip-green"><i class="fas fa-circle-check" aria-hidden="true"></i> Stats requested{p.request_status && p.request_status !== 'Requested' ? ` · ${titleCase(p.request_status)}` : ''}</span>
              : <span class="chip chip-grey"><i class="fas fa-circle" aria-hidden="true"></i> Not requested</span>}
          </li>
        ))}
      </ul>
      <footer class="cm-linked__foot">
        <span class="cm-linked__ref" title="The match reference every dashboard uses for this fixture"><i class="fas fa-link" aria-hidden="true"></i> {fx.match_id}</span>
        {open.length === 0
          ? <span class="chip chip-green"><i class="fas fa-check-double" aria-hidden="true"></i> All linked players covered</span>
          : <button type="button" class="btn btn-primary btn-sm" disabled={closed} onClick={() => onRequest(group)}>
              <i class={`fas ${closed ? 'fa-lock' : 'fa-wand-magic-sparkles'}`} aria-hidden="true"></i>{' '}
              {closed ? 'Request window closed' : `${w.state === 'early' ? 'Prepare' : 'Create'} stats request for ${plural(open.length, 'player')}`}
            </button>}
      </footer>
    </article>
  );
}

export default function LinkedMatchList({ groups, now, onRequest }) {
  return <div class="cm-linked-list">{groups.map((group) => <LinkedMatchCard key={group.key} group={group} now={now} onRequest={onRequest} />)}</div>;
}
