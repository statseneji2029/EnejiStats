/**
 * CareerHistory — a player's verified matches organised by the club they played for, then by
 * competition, then match by match, with a second view by position played.
 *
 * Self-contained: this file and career-history.css are this dashboard's own copy. The data is the
 * `careerHistory` object of the stats endpoints (backend/app/career_history.py), built from the
 * same approved match records as the season totals, so the numbers always agree.
 */
import { useState } from 'preact/hooks';
import './career-history.css';

type Dict = Record<string, any>;
export interface CareerHistoryProps { history: Dict | null | undefined; playerName?: string; }

const number = (value: unknown): number => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const day = (value: unknown): string => {
  const date = value ? new Date(String(value)) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
};
const month = (value: unknown): string => {
  const date = value ? new Date(String(value)) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '';
};
const span = (from: unknown, to: unknown): string => { const a = month(from), b = month(to); return a && b && a !== b ? `${a} – ${b}` : a || b; };
const rating = (value: unknown): string => (value === null || value === undefined || value === '' || !number(value) ? '—' : number(value).toFixed(1));
const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : (word.endsWith('ch') ? 'es' : 's')}`;

function Totals({ row }: { row: Dict }) {
  return (
    <dl class="ech-totals">
      <div><dt>Matches</dt><dd>{number(row.matches)}</dd></div>
      <div><dt>Minutes</dt><dd>{number(row.minutes)}'</dd></div>
      <div><dt>Goals</dt><dd>{number(row.goals)}</dd></div>
      <div><dt>Assists</dt><dd>{number(row.assists)}</dd></div>
      <div><dt>Avg rating</dt><dd>{rating(row.average_rating)}</dd></div>
    </dl>
  );
}
function PositionChips({ rows }: { rows: Dict[] }) {
  if (!rows?.length) return null;
  return (
    <ul class="ech-chips" aria-label="Positions played">
      {rows.map((row) => <li key={row.position} title={`${row.label || row.position}: ${plural(number(row.matches), 'match')}, ${number(row.minutes)} minutes`}><strong>{row.position}</strong> {plural(number(row.matches), 'match')} · {number(row.minutes)}'</li>)}
    </ul>
  );
}

export default function CareerHistory({ history, playerName }: CareerHistoryProps) {
  const clubs: Dict[] = Array.isArray(history?.clubs) ? history!.clubs : [];
  const positions: Dict[] = Array.isArray(history?.positions) ? history!.positions : [];
  const totals: Dict = history?.totals ?? {};
  const [view, setView] = useState<'clubs' | 'positions'>('clubs');
  const [openClub, setOpenClub] = useState<string | null>(clubs[0]?.club ?? null);
  const [openCompetition, setOpenCompetition] = useState<string | null>(clubs[0]?.competitions?.[0] ? `${clubs[0].club}|${clubs[0].competitions[0].competition}` : null);

  if (!clubs.length) {
    return <section class="ech"><p class="ech-empty"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> No verified matches yet. History appears here, club by club, once match statistics are approved.</p></section>;
  }
  const totalMinutes = Math.max(1, positions.reduce((sum, row) => sum + number(row.minutes), 0));
  const categories = [...new Set(positions.map((row) => String(row.category || 'Other')))];

  return (
    <section class="ech" aria-label={playerName ? `${playerName} — career history` : 'Career history'}>
      <header class="ech-summary">
        <div class="ech-summary__lead"><strong>{plural(number(totals.clubs), 'club')}</strong><span>{plural(number(totals.competitions), 'competition')} · {span(totals.first_match, totals.last_match)}</span></div>
        <Totals row={totals} />
      </header>

      <div class="ech-tabs" role="tablist" aria-label="History view">
        <button type="button" role="tab" aria-selected={view === 'clubs'} class={view === 'clubs' ? 'is-active' : ''} onClick={() => setView('clubs')}><i class="fas fa-shield-halved" aria-hidden="true"></i> By club &amp; competition</button>
        <button type="button" role="tab" aria-selected={view === 'positions'} class={view === 'positions' ? 'is-active' : ''} onClick={() => setView('positions')}><i class="fas fa-shirt" aria-hidden="true"></i> By position</button>
      </div>

      {view === 'clubs' ? clubs.map((club, clubIndex) => {
        const isOpen = openClub === club.club;
        return (
          <article key={club.club} class={`ech-club ${isOpen ? 'is-open' : ''}`}>
            <button type="button" class="ech-club__head" aria-expanded={isOpen} onClick={() => setOpenClub(isOpen ? null : club.club)}>
              <span class="ech-club__badge" aria-hidden="true">{String(club.club || '?').split(/\s+/).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}</span>
              <span class="ech-club__name"><strong>{club.club}</strong><small>{clubIndex === 0 ? 'Most recent · ' : ''}{span(club.first_match, club.last_match)} · {plural((club.competitions ?? []).length, 'competition')}</small></span>
              <span class="ech-club__quick">{number(club.matches)} <small>matches</small> · {number(club.minutes)}' · {number(club.goals)}G {number(club.assists)}A</span>
              <i class={`fas fa-chevron-${isOpen ? 'up' : 'down'}`} aria-hidden="true"></i>
            </button>
            {isOpen ? (
              <div class="ech-club__body">
                <Totals row={club} />
                <PositionChips rows={club.positions} />
                {(club.competitions ?? []).map((competition: Dict) => {
                  const key = `${club.club}|${competition.competition}`;
                  const shown = openCompetition === key;
                  const list: Dict[] = Array.isArray(competition.matches_list) ? competition.matches_list : [];
                  return (
                    <section key={key} class="ech-comp">
                      <button type="button" class="ech-comp__head" aria-expanded={shown} onClick={() => setOpenCompetition(shown ? null : key)}>
                        <span class="ech-comp__name"><i class="fas fa-trophy" aria-hidden="true"></i> <strong>{competition.competition}</strong><small>{span(competition.first_match, competition.last_match)}</small></span>
                        <span class="ech-comp__quick">{number(competition.matches)} <small>matches</small> · {number(competition.minutes)}' · {number(competition.goals)}G {number(competition.assists)}A · {rating(competition.average_rating)}</span>
                        <i class={`fas fa-chevron-${shown ? 'up' : 'down'}`} aria-hidden="true"></i>
                      </button>
                      {shown ? (
                        <div class="ech-comp__body">
                          <PositionChips rows={competition.positions} />
                          <div class="ech-scroll" tabIndex={0} role="region" aria-label={`${competition.competition} matches for ${club.club}`}>
                            <table class="ech-table">
                              <thead><tr><th scope="col">Date</th><th scope="col">Opponent</th><th scope="col">Result</th><th scope="col">Position</th><th scope="col" class="is-num">Min</th><th scope="col" class="is-num">G</th><th scope="col" class="is-num">A</th><th scope="col" class="is-num">Rating</th></tr></thead>
                              <tbody>
                                {list.map((match, index) => (
                                  <tr key={match.match_id || index}>
                                    <td>{day(match.date)}</td>
                                    <td><span class="ech-venue">{match.venue_side === 'home' ? 'H' : match.venue_side === 'away' ? 'A' : '·'}</span> {match.opponent || '—'}</td>
                                    <td>{match.result ? <span class={`ech-result ech-result--${String(match.result).toLowerCase()}`}>{match.result}</span> : null} {match.home_score ?? '–'}–{match.away_score ?? '–'}</td>
                                    <td><span class="ech-pos">{match.position_display || '—'}</span></td>
                                    <td class="is-num">{number(match.minutes)}'</td><td class="is-num">{number(match.goals)}</td><td class="is-num">{number(match.assists)}</td><td class="is-num">{rating(match.rating)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : null}
                    </section>
                  );
                })}
              </div>
            ) : null}
          </article>
        );
      }) : (
        <div class="ech-scroll" tabIndex={0} role="region" aria-label="Matches and minutes by position">
          <table class="ech-table ech-table--positions">
            <thead><tr><th scope="col">Position</th><th scope="col" class="is-num">Matches</th><th scope="col">Minutes</th><th scope="col" class="is-num">Goals</th><th scope="col" class="is-num">Assists</th><th scope="col" class="is-num">Avg rating</th></tr></thead>
            {categories.map((category) => (
              <tbody key={category}>
                <tr class="ech-group"><th colSpan={6} scope="colgroup">{category}</th></tr>
                {positions.filter((row) => String(row.category || 'Other') === category).map((row) => (
                  <tr key={row.position}>
                    <th scope="row"><span class="ech-pos">{row.position}</span> <span class="ech-pos__name">{row.label}</span></th>
                    <td class="is-num">{number(row.matches)}</td>
                    <td><span class="ech-minutes"><span class="ech-minutes__bar"><i style={`width:${Math.max(3, Math.round((number(row.minutes) / totalMinutes) * 100))}%`}></i></span><span>{number(row.minutes)}' · {Math.round((number(row.minutes) / totalMinutes) * 100)}%</span></span></td>
                    <td class="is-num">{number(row.goals)}</td><td class="is-num">{number(row.assists)}</td><td class="is-num">{rating(row.average_rating)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          <p class="ech-note">Minutes are split by the time spent in each position. Goals, assists and ratings are counted for the position the player started the match in.</p>
        </div>
      )}
    </section>
  );
}
