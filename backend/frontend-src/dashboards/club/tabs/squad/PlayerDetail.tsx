/** PlayerDetail — full squad-member sheet: profile, contact, season totals and recent matches. */
import ModalDrawer from '../../components/ModalDrawer';
import PlayerInsights from '../../components/PlayerInsights';
import { formatPositions } from '../../lib/positions';
import { fmtDate, getFlagUrl, hideOnError, imageFallback, initialsAvatar } from '../../lib/format';
import type { Dict, SquadPlayer } from '../../types';
import { groupColor, groupOf, hasStats, headlineStats, isActive, isUnavailable, levelOf, playerName, ratingOf, ratingTone, stat, statusLabel } from './logic';

export default function PlayerDetail({ player, onClose, onRequestStats }: { player: SquadPlayer; onClose: () => void; onRequestStats: () => void }) {
  const name = playerName(player);
  const color = groupColor(groupOf(player));
  const flag = getFlagUrl(player.nationality);
  const rating = ratingOf(player);
  const fallback = initialsAvatar(name, 160);
  const tracked = hasStats(player);
  const number = String(player.jersey_number ?? '').trim();
  const whatsapp = String(player.whatsapp || player.phone || '').replace(/[^0-9]/g, '');
  const recent: Dict[] = Array.isArray(player.stats?.recent_matches) ? player.stats!.recent_matches! : [];
  const starts = stat(player, 'matches_started');
  const minutes = stat(player, 'minutes_played');

  const info: Array<[string, preact.ComponentChildren]> = [
    ['Player ID', <span class="cd-mono">{player.player_id}</span>],
    ['Level / Category', levelOf(player) || '—'],
    ['Nationality', <>{flag ? <img src={flag} class="sq-flag" alt="" onError={hideOnError} /> : null}{player.nationality || '—'}</>],
    ['Age', player.dob_visible === false ? `Hidden by player${player.age_range ? ` (age range ${player.age_range})` : ''}` : player.age != null ? `${player.age} years${player.date_of_birth ? ` (${fmtDate(player.date_of_birth)})` : ''}` : '—'],
    ['Height', player.height ? `${player.height} cm` : '—'],
    ['Weight', player.weight ? `${player.weight} kg` : '—'],
    ['Preferred Foot', player.preferred_foot || '—'],
    ['Positions', formatPositions(player.position, player.secondary_positions || []) || '—'],
    ['Position Category', groupOf(player) === 'Other' ? '—' : groupOf(player)],
    ['Status', <span class={`sqx-status${isUnavailable(player) ? ' is-out' : isActive(player) ? ' is-ok' : ''}`}><span class="sqx-dot" aria-hidden="true"></span>{statusLabel(player)}</span>],
    ['Verification', player.is_verified ? 'Verified' : 'Not yet verified'],
    ['Representation', player.has_agent ? player.agent_name || 'Has an agent' : 'No agent on record'],
    ['With Club Since', player.joined_at ? fmtDate(player.joined_at) : '—'],
  ];
  const totals: Array<[string, number | string]> = [
    ['Matches', stat(player, 'matches_played')], ['Starts', starts], ['Minutes', minutes],
    ...headlineStats(player).map(([label, key]): [string, number] => [label, stat(player, key)]),
    ['Yellow Cards', stat(player, 'yellow_cards')], ['Red Cards', stat(player, 'red_cards')],
  ];

  return (
    <ModalDrawer title={<><i class="fas fa-id-card" aria-hidden="true"></i> Player Details</>} onClose={onClose} width={640} flush labelId="cd-squad-player-title">
      <div class="sqx-detail" style={`--pos:${color};`}>
        <div class="sqx-detail__band">
          <span class="sqx-detail__photo">
            <img src={player.photo_url || fallback} alt={name} onError={imageFallback(fallback)} />
            {number ? <span class="sqx-card__number">{number}</span> : null}
          </span>
          <div class="sqx-detail__head">
            <div class="sqx-detail__name">{name}{player.is_verified ? <i class="fas fa-circle-check" title="Verified player" aria-label="Verified" style="margin-left:.35rem;font-size:.85rem;"></i> : null}</div>
            <div class="sqx-detail__tags">
              <span class="sqx-pill sqx-pill--solid">{formatPositions(player.position, player.secondary_positions || []) || 'Position not set'}</span>
              {groupOf(player) !== 'Other' ? <span class="sqx-pill sqx-pill--glass">{groupOf(player)}</span> : null}
              {number ? <span class="sqx-pill sqx-pill--glass">#{number}</span> : null}
            </div>
          </div>
          {rating != null ? <span class={`sqx-rating sqx-rating--lg sqx-rating--${ratingTone(rating)}`} title="Average performance rating"><i class="fas fa-star" aria-hidden="true"></i>{rating.toFixed(1)}</span> : null}
        </div>

        <div class="sqx-detail__body">
          <div class="sq-modal-info-grid sqx-info">
            {info.map(([label, value]) => <div key={label} class="sq-info-cell"><div class="sq-info-label">{label}</div><div class="sq-info-value">{value}</div></div>)}
          </div>

          {player.phone || player.email ? (
            <div class="sqx-section">
              <div class="sqx-section__title"><i class="fas fa-address-book" aria-hidden="true"></i> Contact</div>
              <div class="contact-icons-row">
                {player.phone ? <a href={`tel:${player.phone}`} class="contact-icon-btn contact-icon-phone"><i class="fas fa-phone" aria-hidden="true"></i> {player.phone}</a> : null}
                {whatsapp ? <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noopener noreferrer" class="contact-icon-btn contact-icon-whatsapp"><i class="fab fa-whatsapp" aria-hidden="true"></i> WhatsApp</a> : null}
                {player.email ? <a href={`mailto:${player.email}`} class="contact-icon-btn contact-icon-email"><i class="fas fa-envelope" aria-hidden="true"></i> {player.email}</a> : null}
              </div>
            </div>
          ) : null}

          <div class="sqx-section">
            <div class="sqx-section__title"><i class="fas fa-chart-bar" aria-hidden="true"></i> Season Stats</div>
            {tracked ? (
              <div class="sq-modal-stat-grid sqx-totals">
                {totals.map(([label, value]) => <div key={label} class="sq-modal-stat-item"><div class="sq-modal-stat-val">{value}</div><div class="sq-modal-stat-lbl">{label}</div></div>)}
              </div>
            ) : (
              <div class="sqx-empty">{player.stats_available === false ? 'Season statistics could not be loaded for this player right now.' : 'No approved match statistics yet. Request stats tracking for a match this player is selected for.'}</div>
            )}
          </div>

          {recent.length ? (
            <div class="sqx-section">
              <div class="sqx-section__title"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> Recent Matches</div>
              {recent.map((m, index) => (
                <div key={m.match_id || index} class="sqx-match">
                  <span class="sqx-match__main">
                    <strong>{m.home_team || 'Home'} {m.home_score ?? '—'} – {m.away_score ?? '—'} {m.away_team || 'Away'}</strong>
                    <small>{[fmtDate(m.date), m.competition, m.position_display ? `Played ${m.position_display}` : ''].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span class="sqx-match__nums">
                    <span>{m.minutes_played ?? 0}'</span>
                    {Number(m.goals) ? <span><i class="fas fa-futbol" aria-hidden="true"></i> {m.goals}</span> : null}
                    {Number(m.assists) ? <span><i class="fas fa-hands-helping" aria-hidden="true"></i> {m.assists}</span> : null}
                    {m.performance_score ? <span class={`sqx-rating sqx-rating--${ratingTone(Number(m.performance_score))}`}>{Number(m.performance_score).toFixed(1)}</span> : null}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {tracked ? <PlayerInsights playerId={player.player_id} playerName={name} /> : null}

          <div class="btn-row sqx-detail__actions">
            <a class="btn btn-outline btn-sm" href={`/players/${encodeURIComponent(player.player_id)}`} target="_blank" rel="noopener noreferrer"><i class="fas fa-up-right-from-square" aria-hidden="true"></i> Public Profile</a>
            <button type="button" class="btn btn-primary btn-sm" onClick={onRequestStats}><i class="fas fa-satellite-dish" aria-hidden="true"></i> Request Stats Tracking</button>
            <button type="button" class="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </ModalDrawer>
  );
}
