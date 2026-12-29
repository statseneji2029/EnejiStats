/** PlayerCard — a player in search results and on the watchlist: identity, profile facts, watch and compare. */
import type { ComponentChildren } from 'preact';
import { ageLabel, placeOf } from '../lib/normalize';
import { useScout } from '../state/useScout';
import type { ScoutPlayer } from '../types';
import { Avatar, Tag } from './ui';

export default function PlayerCard({ player, onOpen, note, children }: { player: ScoutPlayer; onOpen: () => void; note?: ComponentChildren; children?: ComponentChildren }) {
  const { isWatched, toggleWatch, watchBusy, inCompare, toggleCompare } = useScout();
  const watched = isWatched(player.id);
  const comparing = inCompare(player.id);
  const facts = [ageLabel(player), player.foot ? `${player.foot} foot` : '', player.height ? `${player.height} cm` : '', player.weight ? `${player.weight} kg` : ''].filter(Boolean);
  const place = placeOf(player);
  return (
    <article class="card sc-pcard">
      <div class="sc-pcard__head">
        <Avatar name={player.name} photo={player.photo} size={52} />
        <div class="sc-pcard__id">
          <button type="button" class="sc-link sc-pcard__name" style="text-align:left;text-decoration:none;" onClick={onOpen}>{player.name}</button>
          <span class="sc-pcard__sub">{[player.club || 'No club', player.level].filter(Boolean).join(' · ')}</span>
          <span class="sc-pcard__sub sc-mono">{player.id}</span>
        </div>
        <button type="button" class="sc-star" aria-pressed={watched} disabled={watchBusy === player.id} onClick={() => { void toggleWatch(player); }}
          aria-label={watched ? `Remove ${player.name} from watchlist` : `Add ${player.name} to watchlist`} title={watched ? 'On your watchlist' : 'Add to watchlist'}>
          <i class={`${watched ? 'fas' : 'far'} fa-star`} aria-hidden="true"></i>
        </button>
      </div>
      <div class="sc-chips">
        {player.position ? <span class="sc-chip sc-chip--pos">{player.position}</span> : null}
        {player.verified ? <Tag tone="green" icon="fa-circle-check">Verified</Tag> : null}
        {player.hasAgent ? <Tag tone="violet" icon="fa-user-tie">Has agent</Tag> : null}
        {facts.map((fact) => <span key={fact} class="sc-chip">{fact}</span>)}
      </div>
      {player.nationality || place ? <div class="sc-pcard__sub"><i class="fas fa-location-dot" aria-hidden="true"></i> {[player.nationality, place].filter(Boolean).join(' · ')}</div> : null}
      {note}
      <div class="sc-pcard__foot">
        <button type="button" class="btn btn-outline btn-sm" onClick={onOpen}><i class="fas fa-id-card" aria-hidden="true"></i> View</button>
        <button type="button" class={`btn btn-sm ${comparing ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={comparing} onClick={() => toggleCompare(player)}>
          <i class="fas fa-scale-balanced" aria-hidden="true"></i> {comparing ? 'Comparing' : 'Compare'}
        </button>
        {children}
      </div>
    </article>
  );
}
