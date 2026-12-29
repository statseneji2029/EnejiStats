/** Watchlist — players the scout follows, kept on the server. */
import { useMemo, useState } from 'preact/hooks';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import PlayerCard from '../components/PlayerCard';
import PlayerSheet from '../components/PlayerSheet';
import ReportModal from '../components/ReportModal';
import { SectionHead } from '../components/ui';
import { formatDate, text } from '../lib/format';
import { useDash } from '../state/useDash';
import { COMPARE_LIMIT, useScout } from '../state/useScout';
import type { ScoutPlayer } from '../types';

export default function WatchlistTab() {
  const { goTab } = useDash();
  const { watchlist, watchError, reloadWatchlist, toggleCompare, inCompare, clearCompare } = useScout();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('recent');
  const [open, setOpen] = useState<ScoutPlayer | null>(null);
  const [report, setReport] = useState(false);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = (watchlist ?? []).filter((entry) => !term || [entry.player.name, entry.player.club, entry.player.position, entry.player.id].some((value) => text(value).toLowerCase().includes(term)));
    if (sort === 'name') list.sort((a, b) => a.player.name.localeCompare(b.player.name));
    if (sort === 'position') list.sort((a, b) => a.player.position.localeCompare(b.player.position));
    if (sort === 'age') list.sort((a, b) => (a.player.age ?? 999) - (b.player.age ?? 999));
    return list;
  }, [watchlist, search, sort]);

  const compareFirst = () => {
    clearCompare();
    window.setTimeout(() => { rows.slice(0, COMPARE_LIMIT).forEach((entry) => { if (!inCompare(entry.player.id)) toggleCompare(entry.player); }); goTab('compare'); }, 0);
  };

  if (watchlist === null) {
    return watchError
      ? <div class="card"><EmptyState tone="error" title="Your watchlist could not be loaded" hint={watchError} onRetry={reloadWatchlist} /></div>
      : <EnejiLoader label="Loading your watchlist…" />;
  }
  return (
    <>
      <div class="card">
        <SectionHead title="Watchlist" icon="fa-star" note={`${watchlist.length} player${watchlist.length === 1 ? '' : 's'} followed`}>
          <button type="button" class="btn btn-outline btn-sm" disabled={rows.length < 2} onClick={compareFirst}><i class="fas fa-scale-balanced" aria-hidden="true"></i> Compare first {Math.min(COMPARE_LIMIT, Math.max(2, rows.length))}</button>
          <button type="button" class="btn btn-primary btn-sm" disabled={!watchlist.length} onClick={() => setReport(true)}><i class="fas fa-file-pen" aria-hidden="true"></i> Summary report</button>
        </SectionHead>
        <div class="sc-search">
          <input type="search" value={search} placeholder="Search your watchlist" aria-label="Search your watchlist" onInput={(event) => setSearch(event.currentTarget.value)} />
          <select value={sort} aria-label="Sort watchlist" onChange={(event) => setSort(event.currentTarget.value)}>
            <option value="recent">Recently added</option><option value="name">Name</option><option value="position">Position</option><option value="age">Youngest first</option>
          </select>
        </div>
      </div>
      {!watchlist.length ? (
        <div class="card"><EmptyState icon="fa-star" title="Your watchlist is empty" hint="Search for players and tap the star to follow them.">
          <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('players')}>Find players</button>
        </EmptyState></div>
      ) : !rows.length ? (
        <div class="card"><EmptyState icon="fa-filter" title="No followed player matches this search" /></div>
      ) : (
        <div class="sc-grid">
          {rows.map((entry) => (
            <PlayerCard key={entry.player.id} player={entry.player} onOpen={() => setOpen(entry.player)}
              note={entry.addedAt ? <div class="sc-pcard__sub"><i class="fas fa-clock" aria-hidden="true"></i> Followed since {formatDate(entry.addedAt)}</div> : undefined} />
          ))}
        </div>
      )}
      {open ? <PlayerSheet player={open} onClose={() => setOpen(null)} /> : null}
      {report ? <ReportModal preset={{ type: 'watchlist_summary' }} onClose={() => setReport(false)} /> : null}
    </>
  );
}
