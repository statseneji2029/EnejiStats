/** PlayerCard — one squad member: identity, position, physical profile, availability and season headline numbers. */
import { formatPositions } from '../../lib/positions';
import { getFlagUrl, hideOnError, imageFallback, initialsAvatar } from '../../lib/format';
import type { SquadPlayer } from '../../types';
import { groupColor, groupOf, hasStats, headlineStats, isActive, isUnavailable, levelOf, playerName, ratingOf, ratingTone, stat, statusLabel } from './logic';

export default function PlayerCard({ player, onOpen }: { player: SquadPlayer; onOpen: () => void }) {
  const name = playerName(player);
  const color = groupColor(groupOf(player));
  const flag = getFlagUrl(player.nationality);
  const rating = ratingOf(player);
  const tracked = hasStats(player);
  const fallback = initialsAvatar(name, 120);
  const unavailable = isUnavailable(player);
  const active = isActive(player);
  const number = String(player.jersey_number ?? '').trim();
  const facts = [
    player.age != null ? `${player.age} yrs` : player.dob_visible === false && player.age_range ? `Age ${player.age_range}` : '',
    player.height ? `${player.height} cm` : '',
    player.preferred_foot ? `${player.preferred_foot} foot` : '',
  ].filter(Boolean);

  return (
    <button type="button" class={`sqx-card${!active ? ' is-inactive' : ''}`} style={`--pos:${color};`} onClick={onOpen} aria-label={`${name}, ${player.position || 'position not set'}. Open player details`}>
      <span class="sqx-card__top">
        <span class="sqx-card__photo">
          <img src={player.photo_url || fallback} alt="" loading="lazy" decoding="async" onError={imageFallback(fallback)} />
          {number ? <span class="sqx-card__number">{number}</span> : null}
        </span>
        <span class="sqx-card__id">
          <span class="sqx-card__name">{name}{player.is_verified ? <i class="fas fa-circle-check sqx-verified" title="Verified player" aria-label="Verified"></i> : null}</span>
          <span class="sqx-card__pos">
            <span class="sqx-pill" title="Registered positions: primary, then secondary in brackets">{formatPositions(player.position, player.secondary_positions || []) || 'Position not set'}</span>
          </span>
          <span class="sqx-card__meta">
            {flag ? <img src={flag} class="sq-flag" alt="" loading="lazy" onError={hideOnError} /> : null}
            {player.nationality ? <span>{player.nationality}</span> : null}
            {levelOf(player) ? <span class="sqx-level">{levelOf(player)}</span> : null}
          </span>
        </span>
        {rating != null ? <span class={`sqx-rating sqx-rating--${ratingTone(rating)}`} title="Average performance rating"><i class="fas fa-star" aria-hidden="true"></i>{rating.toFixed(1)}</span> : null}
      </span>

      {facts.length ? <span class="sqx-card__facts">{facts.map((fact) => <span key={fact}>{fact}</span>)}</span> : null}

      <span class="sqx-card__stats">
        {tracked ? (
          <>
            <span class="sqx-stat"><b>{stat(player, 'matches_played')}</b><small>Apps</small></span>
            <span class="sqx-stat"><b>{stat(player, 'minutes_played')}</b><small>Mins</small></span>
            {headlineStats(player).slice(0, 2).map(([label, key]) => <span key={key} class="sqx-stat"><b>{stat(player, key)}</b><small>{label}</small></span>)}
          </>
        ) : <span class="sqx-card__nostats"><i class="fas fa-chart-simple" aria-hidden="true"></i> {player.stats_available === false ? 'Season stats unavailable' : 'No tracked matches yet'}</span>}
      </span>

      <span class="sqx-card__foot">
        <span class={`sqx-status${unavailable ? ' is-out' : active ? ' is-ok' : ''}`}><span class="sqx-dot" aria-hidden="true"></span>{statusLabel(player)}</span>
        <span class="sqx-card__more">Details <i class="fas fa-chevron-right" aria-hidden="true"></i></span>
      </span>
    </button>
  );
}
