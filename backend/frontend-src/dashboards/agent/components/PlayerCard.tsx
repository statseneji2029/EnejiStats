/** PlayerCard — one player with identity, contract state, location and season numbers. */
import type { ComponentChildren } from 'preact';
import { text } from '../lib/format';
import { ageLabel, contractMeta, contractWindow, locationOf, money } from '../lib/players';
import type { AgentPlayer } from '../types';
import { Avatar, Tag } from './ui';

export default function PlayerCard({ player, children, onOpen }: { player: AgentPlayer; children?: ComponentChildren; onOpen?: () => void }) {
  const meta = contractMeta(player.contractStatus);
  const place = locationOf(player);
  const stats = player.stats;
  const facts = [
    text(player.position), ageLabel(player), text(player.preferredFoot) ? `${text(player.preferredFoot)} foot` : '',
    player.height ? `${player.height} cm` : '', player.weight ? `${player.weight} kg` : '',
  ].filter(Boolean);
  return (
    <article class="card ag-pcard">
      <div class="ag-pcard__head">
        <Avatar name={player.name || 'Player'} photo={player.photoUrl} size={52} />
        <div class="ag-pcard__id">
          {onOpen
            ? <button type="button" class="ag-link ag-pcard__name" style="text-align:left;text-decoration:none;" onClick={onOpen}>{player.name || 'Unnamed player'}</button>
            : <span class="ag-pcard__name">{player.name || 'Unnamed player'}</span>}
          <span class="ag-pcard__sub">{[text(player.club) || 'No club', text(player.category)].filter(Boolean).join(' · ')}</span>
          <span class="ag-pcard__sub ag-mono">{player.id}</span>
        </div>
      </div>
      <div class="ag-chips">
        <Tag tone={meta.tone} icon={meta.icon}>{meta.label}</Tag>
        {player.pendingProposalId ? <Tag tone="violet" icon="fa-paper-plane">Proposal sent</Tag> : null}
        {facts.map((fact) => <span key={fact} class="ag-chip">{fact}</span>)}
      </div>
      {place ? <div class="ag-pcard__sub"><i class="fas fa-location-dot" aria-hidden="true"></i> {place}</div> : null}
      {contractWindow(player.contract) ? <div class="ag-pcard__sub"><i class="fas fa-calendar" aria-hidden="true"></i> {contractWindow(player.contract)}</div> : null}
      {money(player.marketValue) ? <div class="ag-pcard__sub"><i class="fas fa-tag" aria-hidden="true"></i> Market value {money(player.marketValue)}</div> : null}
      {stats ? (
        <div class="ag-pcard__stats" aria-label="Season numbers">
          <div><b>{stats.matchesPlayed}</b><span>Played</span></div>
          <div><b>{stats.totalGoals}</b><span>Goals</span></div>
          <div><b>{stats.totalAssists}</b><span>Assists</span></div>
          <div><b>{stats.avgRating ? stats.avgRating.toFixed(1) : '–'}</b><span>Rating</span></div>
        </div>
      ) : null}
      {children ? <div class="ag-pcard__foot">{children}</div> : null}
    </article>
  );
}
