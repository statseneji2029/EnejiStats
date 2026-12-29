// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/** Match Centre — the "you made the matchday squad" announcement. */
import {
  WINDOW_MAX_H, lc, plural, fmtDate, fmtWhen, fmtDuration, windowState, windowChip,
} from './logic';
import ModalDrawer from '../../components/ModalDrawer';

/* ═══════════════════════════════════════════════════════════
   MATCHDAY SQUAD ANNOUNCEMENT
   Shown only while kickoff is in the future, the club has not withdrawn the squad and no live stats request exists.
   The shared clock re-evaluates this continuously, so it disappears the moment kickoff passes.
═══════════════════════════════════════════════════════════ */
export const sideTeam = (s) => s.club_name || (lc(s.player_represents) === 'away' ? s.away_team : s.home_team) || 'Your club';

const Cell = ({ icon, label, wide, children }) => (
  <div class={`matchday-selection-field${wide ? ' matchday-selection-field--wide' : ''}`}>
    <small><i class={`fas ${icon}`} aria-hidden="true"></i> {label}</small>
    {children}
  </div>
);

export function MatchdaySelectionModal({ sel, now, more, onDismiss, onRequest }) {
  const w = windowState(sel.match_date, sel.match_time, sel.match_timezone, now);
  const chip = windowChip(w, now);
  const ko = sel._ko;
  const place = [sel.venue_detailed_address, sel.venue_city, sel.venue_state, sel.venue_lga, sel.venue_region, sel.venue_province, sel.venue_county, sel.venue_country].filter(Boolean);
  return <ModalDrawer title={<><i class="fas fa-circle-check" aria-hidden="true"></i> You made the matchday squad!</>} onClose={onDismiss} width={620} labelId="matchday-selection-title">
      <p class="confirm-dialog__message">Club announcement: your club has published its lineup and selected you for this fixture.{Number.isFinite(ko) ? ` Kickoff is in ${fmtDuration(ko - now)}.` : ''}</p>
      <div class="matchday-selection-teams">{sel.home_team || 'Home team'} <span>vs</span> {sel.away_team || 'Away team'}</div>
      <div style="text-align:center;margin-top:.5rem;"><span class={`chip chip-${chip.tone}`}><i class={`fas ${chip.icon}`} aria-hidden="true"></i> {chip.text}</span></div>
      <div class="matchday-selection-grid">
        <Cell icon="fa-calendar" label="Match date"><strong>{sel.match_date ? fmtDate(sel.match_date) : 'To be confirmed'}</strong></Cell>
        <Cell icon="fa-clock" label="Kick-off"><strong>{sel.match_time ? `${sel.match_time} (${sel.match_timezone})` : 'To be confirmed'}</strong></Cell>
        <Cell icon="fa-trophy" label="Competition"><strong>{sel.competition || sel.match_type || 'Match'}</strong></Cell>
        <Cell icon="fa-shirt" label="Your club / side"><strong>{sideTeam(sel)} · {(sel.player_represents || 'home').toUpperCase()}</strong></Cell>
        <Cell icon="fa-location-dot" label="Venue & location" wide>
          <strong>{sel.venue_name || sel.venue_address || 'Venue to be confirmed'}</strong>
          {place.length ? <span class="pd-muted">{place.join(', ')}</span> : null}
          {sel.venue_type ? <span class="pd-muted" style="display:block;margin-top:4px">Venue type: {sel.venue_type}</span> : null}
        </Cell>
        <Cell icon="fa-hashtag" label="Match reference"><strong>{sel.match_id}</strong></Cell>
        <Cell icon="fa-user-check" label="Squad status"><strong>Selected · Matchday squad</strong></Cell>
      </div>
      <p class="pd-muted">
        {w.state === 'early' ? `You can prepare your request now, but it can only be submitted from ${fmtWhen(w.opensAt)} (${WINDOW_MAX_H} hours before kickoff).`
          : 'You can request official match statistics for this fixture. The match reference and fixture details are carried into the request form automatically. Requesting is optional.'}
      </p>
      {more > 0 ? <p class="pd-muted" style="margin-top:.5rem;"><i class="fas fa-layer-group" aria-hidden="true"></i> {plural(more, 'more upcoming selection')} waiting for you in Upcoming Matches.</p> : null}
      <div class="btn-row" style="justify-content:flex-end;">
        <button type="button" class="btn btn-outline" onClick={onDismiss}>Maybe later</button>
        <button type="button" class="btn btn-primary" data-autofocus onClick={() => onRequest(sel)}>
          <i class="fas fa-paper-plane" aria-hidden="true"></i> {w.state === 'early' ? 'Prepare request' : 'Request match stats'}
        </button>
      </div>
    </ModalDrawer>;
}
