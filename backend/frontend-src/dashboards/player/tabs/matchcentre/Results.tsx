// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/** Match Centre — recent results with per-match stat matrix, filters and pagination. */
import { useState, useMemo } from 'preact/hooks';
import {
  RESULTS_PER_PAGE, lc, uniq, fmtDate,
} from './logic';
import EmptyState from '../../components/EmptyState';
import MatrixCard from '../../components/MatrixCard';
import { getMatchPerfBadge, getPerfClass, getResultClass } from '../../lib/matchStats';

/* ═══════════════════════════════════════════════════════════
   MATCH STATS MATRIX & RECENT RESULTS
═══════════════════════════════════════════════════════════ */
export const RESULT_GROUPS = { W: ['W', 'WIN', 'WON'], L: ['L', 'LOSS', 'LOST'], D: ['D', 'DRAW'] };

export const EMPTY_FILTER = { result: 'all', search: '', from: '', to: '', competition: 'all' };
export function ResultsCard({ matches, posGroup, failed, onRetry }) {
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(null);
  const patchFilter = (p) => { setFilter((f) => ({ ...f, ...p })); setPage(1); };
  const dateOf = (m) => String(m.date || m.match_date || '').slice(0, 10);
  const competitions = useMemo(() => uniq(matches.map((m) => m.competition)).sort((a, b) => String(a).localeCompare(String(b))), [matches]);
  const filtered = useMemo(() => matches.filter((m) => {
    if (filter.result !== 'all' && !RESULT_GROUPS[filter.result].includes(String(m.result || '').toUpperCase())) return false;
    const q = lc(filter.search);
    if (q && ![m.home_team, m.away_team, m.competition, m.match_id, m._id, m.venue, m.stadium].some((x) => lc(x).includes(q))) return false;
    const date = dateOf(m);
    if (filter.from && date && date < filter.from) return false;
    if (filter.to && date && date > filter.to) return false;
    return filter.competition === 'all' || String(m.competition || '') === filter.competition;
  }).sort((a, b) => dateOf(b).localeCompare(dateOf(a))), [matches, filter]);
  const pages = Math.max(1, Math.ceil(filtered.length / RESULTS_PER_PAGE));
  const safePage = Math.min(page, pages);
  const paged = filtered.slice((safePage - 1) * RESULTS_PER_PAGE, safePage * RESULTS_PER_PAGE);
  const summary = useMemo(() => {
    const s = { W: 0, D: 0, L: 0, goals: 0, assists: 0, perf: 0, rated: 0 };
    filtered.forEach((m) => {
      const r = String(m.result || '').toUpperCase();
      Object.keys(RESULT_GROUPS).forEach((k) => { if (RESULT_GROUPS[k].includes(r)) s[k] += 1; });
      s.goals += Number(m.stats?.goals) || 0; s.assists += Number(m.stats?.assists) || 0;
      const p = Number(m.performance_score); if (p) { s.perf += p; s.rated += 1; }
    });
    return s;
  }, [filtered]);

  return <section id="mc-card-history" class="card" aria-labelledby="mc-title-history">
      <div class="card-title"><span id="mc-title-history"><i class="fas fa-flag-checkered"></i> Recent Match Results</span><span class="count-pill">{filtered.length}</span></div>
      {matches.length ? <div class="mc-filter-grid">
          <input class="mc-search" type="search" aria-label="Search match results" placeholder="Search teams, competition, venue or reference…" value={filter.search} onInput={(e) => patchFilter({ search: e.target.value })} />
          <select aria-label="Filter by result" value={filter.result} onChange={(e) => patchFilter({ result: e.target.value })}><option value="all">All results</option><option value="W">Wins</option><option value="D">Draws</option><option value="L">Losses</option></select>
          <select aria-label="Filter by competition" value={filter.competition} onChange={(e) => patchFilter({ competition: e.target.value })}><option value="all">All competitions</option>{competitions.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          <label class="mc-datef">From <input type="date" aria-label="From date" value={filter.from} onChange={(e) => patchFilter({ from: e.target.value })} /></label>
          <label class="mc-datef">To <input type="date" aria-label="To date" value={filter.to} min={filter.from || undefined} onChange={(e) => patchFilter({ to: e.target.value })} /></label>
          <button type="button" onClick={() => { setFilter(EMPTY_FILTER); setPage(1); }}>Clear filters</button>
        </div> : null}
      {filtered.length ? <div class="mc-stat-strip" aria-label="Summary of the matches shown">
          <div class="mc-stat"><strong>{filtered.length}</strong><span>Played</span></div>
          <div class="mc-stat"><strong>{summary.W}-{summary.D}-{summary.L}</strong><span>W-D-L</span></div>
          <div class="mc-stat"><strong>{summary.goals}</strong><span>Goals</span></div>
          <div class="mc-stat"><strong>{summary.assists}</strong><span>Assists</span></div>
          <div class="mc-stat"><strong>{summary.rated ? (summary.perf / summary.rated).toFixed(1) : '—'}</strong><span>Avg rating</span></div>
        </div> : null}
      {failed && !matches.length
        ? <EmptyState tone="error" title="Match results could not be loaded" hint="Check your connection and try again." onRetry={onRetry} />
        : paged.length === 0
        ? <EmptyState icon="fa-futbol" title={matches.length ? 'No matches match these filters' : 'No completed results yet'} hint={matches.length ? 'Try clearing or changing your filters.' : undefined} />
        : paged.map((m, i) => {
            const id = m.match_id || m._id || `m${i}`;
            const perf = Number(m.performance_score);
            const toggle = () => setExpanded((cur) => (cur === id ? null : id));
            const venue = m.actual_venue || m.venue || m.stadium;
            return <div key={id} class="match-card" role="button" tabIndex="0" aria-expanded={expanded === id}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }} onClick={toggle}>
                <div class="match-card-header">
                  <span class="match-teams-display">{m.home_team || 'Home team'} vs {m.away_team || 'Away team'}</span>
                  <span class="match-score-display">{m.home_score ?? '?'} – {m.away_score ?? '?'}</span>
                  <span class={`result-badge ${getResultClass(m.result)}`}>{m.result || '?'}</span>
                  {perf ? <span class={`perf-score ${getPerfClass(perf)}`}>{perf.toFixed(1)}/10</span> : null}
                </div>
                <div class="match-card-meta">
                  <span><i class="fas fa-calendar"></i> {fmtDate(m.date || m.match_date)}</span>
                  {m.competition ? <span><i class="fas fa-trophy"></i> {m.competition}</span> : null}
                  {m.minutes_played != null ? <span><i class="fas fa-clock"></i> {m.minutes_played}'</span> : null}
                  {m.stats?.goals != null || m.stats?.assists != null ? <span><i class="fas fa-futbol"></i> {m.stats?.goals != null ? `${m.stats.goals}G` : '—'} / {m.stats?.assists != null ? `${m.stats.assists}A` : '—'}</span> : null}
                  {venue ? <span><i class="fas fa-location-dot"></i> {venue}</span> : null}
                  {m.performance_score_status === 'withheld' ? <span title={m.performance_score_note || ''}><i class="fas fa-circle-info"></i> Performance score not published — {Number(m.performance_coverage?.tracked_players) || 0} of 22 players tracked</span> : null}
                </div>
                {expanded === id ? <div class="match-expanded" onClick={(e) => e.stopPropagation()}><MatrixCard title="Match Stats" stats={m.stats || {}} goalBreakdown={m.goal_breakdown || null} performanceBadge={getMatchPerfBadge(m.performance_score)} posGroup={posGroup} /></div> : null}
              </div>;
          })}
      {pages > 1 ? <div class="pagination">
          <button type="button" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Previous</button>
          <span>Page {safePage} of {pages}</span>
          <button type="button" disabled={safePage >= pages} onClick={() => setPage(safePage + 1)}>Next</button>
        </div> : null}
    </section>;
}
