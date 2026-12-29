// @ts-nocheck — sits beside the ported club Match Centre modules and shares their untyped helpers.
/** Club cards for Match Requests — the squad-card layout for a club: badge, level, location, home ground and season numbers. */
import { getFlagUrl, imageFallback, initialsAvatar } from '../../lib/format';
import { cap, cardMetricCells, clsx, hideOnError, humanize, placeLine } from './logic';

export const clubNameOf = (c) => c?.club_name || c?.name || 'Club';
export const clubBadgeOf = (c) => c?.photo_url || c?.badge_url || c?.logo || c?.photo || '';
export const clubCategoryOf = (c) => cap(humanize(c?.club_category || c?.category || c?.club_level || '')).replace(/^—$/, '');

/** Club badge with an initials fallback, so a missing or broken logo never leaves a gap. */
export function ClubBadge({ club, size = 58 }) {
  const name = clubNameOf(club);
  const fallback = initialsAvatar(name, size * 2);
  return (<img class="mcx-badge" style={`width:${size}px;height:${size}px;`} src={clubBadgeOf(club) || fallback} alt="" loading="lazy" decoding="async" onError={imageFallback(fallback)} />);
}

/** The venue facts a club card and the request form show. GPS coordinates are deliberately left out. */
export const venueFacts = (v) => [
  ['Address', v.venue_detailed_address],
  ['City / Town', v.venue_city],
  ['LGA / Area', v.venue_lga],
  ['State / Region', v.venue_state || v.venue_region || v.venue_province],
  ['Country', v.venue_country],
  ['Pitch type', v.venue_type],
  ['Capacity', v.venue_capacity ? Number(v.venue_capacity).toLocaleString() : ''],
].filter(([, value]) => String(value || '').trim());

export function VenueBlock({ club }) {
  const name = club.venue_name || club.home_ground || '';
  const facts = venueFacts(club);
  return (<div class="mcx-venue">
      <div class="mcx-venue__name"><i class="fas fa-location-dot" aria-hidden="true"></i> {name || 'Home ground not provided'}
        {club.venue_registered ? (<span class="mcx-tag">Registered venue</span>) : null}</div>
      {facts.length ? (<dl class="mcx-venue__grid">{facts.map(([label, value]) => (<div key={label} class={label === 'Address' ? 'wide' : ''}><dt>{label}</dt><dd>{value}</dd></div>))}</dl>) : null}
    </div>);
}

export function MetricStrip({ club, filters }) {
  const cells = cardMetricCells(club, filters);
  const played = club?.metrics?.matches_played;
  return (<div>
      <div class="mcx-stats" style={`grid-template-columns:repeat(${Math.min(cells.length, 4)},1fr);`}>
        {cells.map((cell) => (<div key={cell.key} class={clsx('mcx-stat', cell.filtered && 'is-filtered', cell.empty && 'is-empty')} title={cell.filtered ? `Filtered: ${cell.range}` : cell.label}>
            <b>{cell.text}</b><small>{cell.label}</small>
            {cell.filtered ? (<em><i class="fas fa-filter" aria-hidden="true"></i> {cell.range}</em>) : null}
          </div>))}
      </div>
      <div class="mcx-stats__note">{played ? `Averages per match · ${played} match${played === 1 ? '' : 'es'} recorded` : 'No recorded matches yet'}</div>
    </div>);
}

export default function ClubCard({ club, filters, onSelect }) {
  const name = clubNameOf(club);
  const category = clubCategoryOf(club);
  const flag = getFlagUrl(club.country);
  const facts = [club.founded ? `Founded ${club.founded}` : '', club.league, club.division, club.jersey_color ? `Kit: ${club.jersey_color}` : ''].filter(Boolean);
  const place = placeLine(club.city, club.lga, club.state, club.country);
  return (<article class="mcx-card" onClick={() => onSelect(club)}>
      <div class="mcx-card__top">
        <ClubBadge club={club} />
        <div class="mcx-card__id">
          <div class="mcx-card__name">{name}{club.is_verified ? (<i class="fas fa-circle-check mcx-verified" title="Verified club" aria-label="Verified"></i>) : null}</div>
          <div class="mcx-card__pills">
            {category ? (<span class="mcx-pill">{category}</span>) : null}
            {club.club_nickname ? (<span class="mcx-pill mcx-pill--soft">{club.club_nickname}</span>) : null}
          </div>
          <div class="mcx-card__meta">
            {flag ? (<img src={flag} alt="" loading="lazy" onError={hideOnError} />) : null}
            <span>{place || 'Location not provided'}</span>
          </div>
        </div>
      </div>
      {facts.length ? (<div class="mcx-card__facts">{facts.map((fact) => (<span key={fact}>{fact}</span>))}</div>) : null}
      <VenueBlock club={club} />
      <MetricStrip club={club} filters={filters} />
      <div class="mcx-card__foot">
        <span class="mcx-card__idtext">{club.club_id || ''}</span>
        <button type="button" class="btn btn-primary btn-sm" aria-label={`Send a match request to ${name}`}><i class="fas fa-handshake" aria-hidden="true"></i> Request match</button>
      </div>
    </article>);
}

/** Two clubs side by side: who plays whom, and who is at home once the position is chosen. */
export function Matchup({ home, away, pending }) {
  const side = (club, label) => (<div class="mcx-matchup__side">
      <ClubBadge club={club} size={46} />
      <div><small>{label}</small><strong>{clubNameOf(club)}</strong>
        <span>{placeLine(clubCategoryOf(club), club?.city, club?.state) || ' '}</span></div>
    </div>);
  return (<div class="mcx-matchup">
      {side(home, pending ? 'Your club' : 'Home team')}
      <div class="mcx-matchup__vs">vs</div>
      {side(away, pending ? 'Opponent' : 'Away team')}
    </div>);
}
