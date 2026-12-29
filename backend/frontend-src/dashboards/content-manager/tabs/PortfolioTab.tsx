/** PortfolioTab — every player under an accepted content management agreement, with their wallet, requests and agreement. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import { daysUntil, fmtDate, isOpenRequest, lc, plural, titleCase, tokens } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import type { ManagedPlayer } from '../types';
import { clubKeyOf } from './matchcentre/logic';

const PAGE_SIZE = 9;
type Sort = 'name' | 'tokens' | 'agreement';

export default function PortfolioTab() {
  const { data, failed, reload, goTab, requestStats, openReport, openAgreement, openSocial, toast } = useDashboard();
  const { players, requests } = data;
  const [filters, setFilters] = useState({ search: '', club: 'all', position: 'all', sort: 'name' as Sort });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);

  const clubs = useMemo(() => [...new Set(players.map((p) => p.club_name).filter(Boolean))].sort(), [players]);
  const positions = useMemo(() => [...new Set(players.map((p) => p.position_category).filter(Boolean))].sort(), [players]);
  const openByPlayer = useMemo(() => {
    const counts = new Map<string, number>();
    requests.filter(isOpenRequest).forEach((r) => { const id = String(r.player_id || ''); if (id) counts.set(id, (counts.get(id) || 0) + 1); });
    return counts;
  }, [requests]);

  const visible = useMemo(() => {
    const q = lc(filters.search);
    const list = players.filter((p) => (!q || [p.name, p.club_name, p.position, p.nationality, p.player_id].some((x) => lc(x).includes(q)))
      && (filters.club === 'all' || (filters.club === 'none' ? !p.club_name : p.club_name === filters.club))
      && (filters.position === 'all' || p.position_category === filters.position));
    return [...list].sort((a, b) => {
      if (filters.sort === 'tokens') return (Number(b.token_available) || 0) - (Number(a.token_available) || 0);
      if (filters.sort === 'agreement') return String(a.contract_end_date || '9999').localeCompare(String(b.contract_end_date || '9999'));
      return a.name.localeCompare(b.name);
    });
  }, [players, filters]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  useEffect(() => { setPage(1); }, [filters]);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);
  // Players who left the portfolio leave the selection.
  useEffect(() => { setSelected((ids) => ids.filter((id) => players.some((p) => p.player_id === id))); }, [players]);
  const shown = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggle = (player: ManagedPlayer) => {
    if (selected.includes(player.player_id)) { setSelected((ids) => ids.filter((id) => id !== player.player_id)); return; }
    const anchor = players.find((p) => p.player_id === selected[0]);
    if (anchor && clubKeyOf(anchor) !== clubKeyOf(player)) { toast(`${player.name} plays for a different club than ${anchor.name}. One stats request covers players of the same club.`, 'warning', 6000); return; }
    setSelected((ids) => [...ids, player.player_id]);
  };
  const reset = () => setFilters({ search: '', club: 'all', position: 'all', sort: 'name' });

  if (failed.includes('players') && !players.length) {
    return <div class="card"><EmptyState tone="error" icon="fa-cloud-bolt" title="Your players could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['players']); }} /></div>;
  }
  if (!players.length) {
    return (
      <div class="card">
        <div class="card-title"><span><i class="fas fa-users"></i> My Players</span></div>
        <EmptyState icon="fa-users-slash" title="No managed players yet" hint="Send a player a content management agreement. They join your portfolio as soon as they accept it.">
          <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('discover')}><i class="fas fa-compass" aria-hidden="true"></i> Find players</button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div>
      <section class="card" aria-labelledby="cm-portfolio-title">
        <div class="card-title"><span id="cm-portfolio-title"><i class="fas fa-users"></i> My Players</span><span class="count-pill">{visible.length}</span></div>
        <div class="mc-sub">Players who accepted your content management agreement. Stats requests are paid from each player's own token wallet.</div>
        <div class="mc-filter-grid cm-filter-5">
          <input class="mc-search" type="search" aria-label="Search players" placeholder="Search name, ID, club, country or position…" value={filters.search} onInput={(e) => setFilters((f) => ({ ...f, search: e.currentTarget.value }))} />
          <select aria-label="Filter by club" value={filters.club} onChange={(e) => setFilters((f) => ({ ...f, club: e.currentTarget.value }))}>
            <option value="all">All clubs</option>
            {clubs.map((club) => <option key={club} value={club}>{club}</option>)}
            {players.some((p) => !p.club_name) ? <option value="none">No registered club</option> : null}
          </select>
          <select aria-label="Filter by position" value={filters.position} onChange={(e) => setFilters((f) => ({ ...f, position: e.currentTarget.value }))}>
            <option value="all">All positions</option>
            {positions.map((position) => <option key={position} value={position}>{position}</option>)}
          </select>
          <select aria-label="Sort players" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.currentTarget.value as Sort }))}>
            <option value="name">Sort: name</option><option value="tokens">Sort: tokens available</option><option value="agreement">Sort: agreement ending first</option>
          </select>
          <button type="button" onClick={reset}>Reset</button>
        </div>

        {selected.length ? (
          <div class="cm-selection-bar" role="status">
            <span><strong>{plural(selected.length, 'player')}</strong> selected for one stats request</span>
            <span class="row">
              <button type="button" class="btn btn-primary btn-sm" onClick={() => { requestStats(selected); setSelected([]); }}><i class="fas fa-chart-line" aria-hidden="true"></i> Request stats for selected</button>
              <button type="button" class="btn btn-outline btn-sm" onClick={() => setSelected([])}>Clear</button>
            </span>
          </div>
        ) : null}

        {shown.length ? (
          <div class="cm-player-grid">
            {shown.map((p) => {
              const on = selected.includes(p.player_id);
              const days = daysUntil(p.contract_end_date);
              const openCount = openByPlayer.get(p.player_id) || 0;
              const available = Number(p.token_available) || 0;
              return (
                <article key={p.player_id} class={`cm-player${on ? ' is-selected' : ''}`} aria-label={p.name}>
                  <header class="cm-player__head">
                    <Avatar name={p.name} src={p.photo_url} size={58} />
                    <div class="cm-player__id">
                      <div class="cm-player__name">{p.name}{p.is_verified ? <i class="fas fa-circle-check cm-player__verified" title="Verified player" aria-label="Verified player"></i> : null}</div>
                      <div class="cm-player__ref">{p.player_id}</div>
                    </div>
                    <label class="cm-player__select" title="Select for one stats request">
                      <input type="checkbox" checked={on} onChange={() => toggle(p)} aria-label={`Select ${p.name}`} />
                    </label>
                  </header>
                  <div class="cm-player__chips">
                    <span class="chip chip-blue"><i class="fas fa-shield-halved" aria-hidden="true"></i> {p.club_name || 'No registered club'}</span>
                    {p.position ? <span class="chip chip-grey" title="Registered positions: primary, then secondary in brackets"><i class="fas fa-shirt" aria-hidden="true"></i> {p.position_display || p.position}</span> : null}
                    <span class="chip chip-green">{titleCase(p.pricing_level)} rate</span>
                  </div>
                  <dl class="cm-player__facts">
                    <div><dt>Tokens available</dt><dd class={available <= 0 ? 'is-low' : ''}>{tokens(available)}{Number(p.token_locked) > 0 ? <small> · {p.token_locked} locked</small> : null}</dd></div>
                    <div><dt>Open requests</dt><dd>{openCount}</dd></div>
                    <div><dt>Agreement ends</dt><dd class={days !== null && days <= 30 ? 'is-low' : ''}>{p.contract_end_date ? fmtDate(p.contract_end_date) : 'Not set'}{days !== null && days >= 0 && days <= 30 ? <small> · {plural(days, 'day')} left</small> : null}</dd></div>
                  </dl>
                  <footer class="cm-player__actions">
                    <button type="button" class="btn btn-primary btn-sm" onClick={() => requestStats([p.player_id])}><i class="fas fa-chart-line" aria-hidden="true"></i> Request stats</button>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => openReport(p)}><i class="fas fa-file-lines" aria-hidden="true"></i> Report</button>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => openSocial(p.player_id)}><i class="fas fa-image" aria-hidden="true"></i> Card</button>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => openAgreement(p)}><i class="fas fa-file-signature" aria-hidden="true"></i> Agreement</button>
                  </footer>
                </article>
              );
            })}
          </div>
        ) : <EmptyState icon="fa-filter" title="No players fit these filters" hint="Try a different search or reset the filters." onRetry={reset} retryLabel="Reset filters" />}

        {pages > 1 ? (
          <nav class="pagination" aria-label="Player pages">
            <button type="button" onClick={() => setPage((n) => Math.max(1, n - 1))} disabled={page === 1}>Previous</button>
            <span aria-live="polite">Page {page} of {pages}</span>
            <button type="button" onClick={() => setPage((n) => Math.min(pages, n + 1))} disabled={page === pages}>Next</button>
          </nav>
        ) : null}
      </section>
    </div>
  );
}
