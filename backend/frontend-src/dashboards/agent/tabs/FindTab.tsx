/** Find Players — discovery search with location, profile and statistics filters; proposals start here. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { contractApi, discoveryApi, isAbortError, locationApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import PlayerCard from '../components/PlayerCard';
import ProposalModal from '../components/ProposalModal';
import { Field, SectionHead, Stale } from '../components/ui';
import { errorText } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { AgentPlayer, Dict, SearchResult } from '../types';

interface Filters {
  q: string; country: string; state: string; lga: string; continent: string; africaRegion: string; level: string; positionCategory: string; position: string;
  foot: string; ageMin: string; ageMax: string; heightMin: string; heightMax: string; goalsMin: string; assistsMin: string; matchesMin: string;
  ratingMin: string; sortBy: string; sortOrder: string; freeOnly: boolean;
}
const EMPTY: Filters = {
  q: '', country: '', state: '', lga: '', continent: '', africaRegion: '', level: '', positionCategory: '', position: '', foot: '',
  ageMin: '', ageMax: '', heightMin: '', heightMax: '', goalsMin: '', assistsMin: '', matchesMin: '', ratingMin: '', sortBy: 'name', sortOrder: 'asc', freeOnly: false,
};
const PAGE_SIZE = 24;
const choose = (label: string, values: string[]) => [{ value: '', label }, ...values.map((value) => ({ value, label: value }))];

export default function FindTab({ active }: { active: boolean }) {
  const { uid, toast, version, refresh } = useDash();
  const meta = useLoad((signal) => discoveryApi.meta(signal), [], active);
  const countries = useLoad((signal) => locationApi.countries(signal), [], active);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [advanced, setAdvanced] = useState(false);
  const [regions, setRegions] = useState<string[]>([]);
  const [subregions, setSubregions] = useState<string[]>([]);
  const [result, setResult] = useState<{ data: SearchResult | null; loading: boolean; error: string }>({ data: null, loading: false, error: '' });
  const [proposal, setProposal] = useState<AgentPlayer | null>(null);
  const [cancel, setCancel] = useState<AgentPlayer | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const debounce = useRef(0);

  const set = <K extends keyof Filters>(key: K) => (value: Filters[K]) => setFilters((current) => ({ ...current, [key]: value }));

  // Typing in the search box applies itself after a short pause; the other filters apply with the button.
  useEffect(() => {
    window.clearTimeout(debounce.current);
    debounce.current = window.setTimeout(() => { setApplied((current) => (current.q === filters.q ? current : { ...current, q: filters.q })); setPage(1); }, 400);
    return () => window.clearTimeout(debounce.current);
  }, [filters.q]);

  useEffect(() => {
    setRegions([]); setSubregions([]);
    if (!filters.country) return undefined;
    const controller = new AbortController();
    locationApi.regions(filters.country, controller.signal).then((data) => setRegions((data.regions || []).map((item: any) => (typeof item === 'string' ? item : item.name)).filter(Boolean))).catch(() => undefined);
    return () => controller.abort();
  }, [filters.country]);

  useEffect(() => {
    setSubregions([]);
    if (!filters.country || !filters.state) return undefined;
    const controller = new AbortController();
    locationApi.subregions(filters.country, filters.state, controller.signal).then((data) => setSubregions((data.subregions || []).map((item: any) => (typeof item === 'string' ? item : item.name)).filter(Boolean))).catch(() => undefined);
    return () => controller.abort();
  }, [filters.country, filters.state]);

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    setResult((current) => ({ ...current, loading: true, error: '' }));
    const f = applied;
    discoveryApi.search({
      q: f.q.trim(), countries: f.country ? [f.country] : [], states: f.state ? [f.state] : [], lgas: f.lga ? [f.lga] : [],
      continents: f.continent ? [f.continent] : [], africa_regions: f.africaRegion ? [f.africaRegion] : [],
      levels: f.level ? [f.level] : [], position_categories: f.positionCategory ? [f.positionCategory] : [], positions: f.position ? [f.position] : [],
      preferred_foot: f.foot, age_min: f.ageMin, age_max: f.ageMax, height_min: f.heightMin, height_max: f.heightMax,
      goals_min: f.goalsMin, assists_min: f.assistsMin, matches_min: f.matchesMin, rating_min: f.ratingMin,
      sort_by: f.sortBy, sort_order: f.sortOrder, page, page_size: PAGE_SIZE,
    }, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ data, loading: false, error: '' }); })
      .catch((error) => { if (!controller.signal.aborted && !isAbortError(error)) setResult((current) => ({ ...current, loading: false, error: errorText(error) })); });
    return () => controller.abort();
  }, [applied, page, active, version, attempt]);

  const apply = (event?: Event) => { event?.preventDefault(); setApplied(filters); setPage(1); };
  const reset = () => { setFilters(EMPTY); setApplied(EMPTY); setPage(1); };
  const activeCount = useMemo(() => (Object.keys(EMPTY) as (keyof Filters)[]).filter((key) => !['q', 'sortBy', 'sortOrder'].includes(key) && applied[key] !== EMPTY[key]).length, [applied]);

  const positions = filters.positionCategory && meta.data ? meta.data.position_categories[filters.positionCategory] ?? [] : meta.data?.all_positions ?? [];
  const countryOptions = [{ value: '', label: 'Any country' }, ...((countries.data?.countries as Dict[] | undefined) ?? []).map((country) => ({ value: String(country.code), label: String(country.name) }))];
  const players = (result.data?.players ?? []).filter((player) => !applied.freeOnly || player.contractStatus === 'none' || player.contractStatus === 'expired');
  const pages = result.data ? Math.max(1, Math.ceil(result.data.total / PAGE_SIZE)) : 1;
  const ranges: [string, keyof Filters, keyof Filters | null, number, number][] = [
    ['Age', 'ageMin', 'ageMax', 10, 60], ['Height (cm)', 'heightMin', 'heightMax', 100, 230],
  ];

  const confirmCancel = async () => {
    if (!cancel?.pendingProposalId) return;
    setCancelling(true);
    try {
      await contractApi.cancel(uid, cancel.pendingProposalId);
      toast('Proposal cancelled.', 'success');
      setCancel(null);
      refresh();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <>
      <form class="card" onSubmit={apply}>
        <SectionHead title="Find players" icon="fa-magnifying-glass" note="Search every registered player. Statistics come from matches tracked by EnejiStats data officers." />
        <div class="ag-search">
          <input type="search" value={filters.q} placeholder="Name, club, nationality or player ID" aria-label="Search players" onInput={(event) => set('q')(event.currentTarget.value)} />
          <select value={filters.sortBy} aria-label="Sort by" onChange={(event) => { set('sortBy')(event.currentTarget.value); setApplied((c) => ({ ...c, sortBy: event.currentTarget.value })); setPage(1); }}>
            <option value="name">Sort: Name</option><option value="position">Sort: Position</option><option value="nationality">Sort: Nationality</option><option value="category">Sort: Level</option>
          </select>
          <select value={filters.sortOrder} aria-label="Sort order" onChange={(event) => { set('sortOrder')(event.currentTarget.value); setApplied((c) => ({ ...c, sortOrder: event.currentTarget.value })); setPage(1); }}>
            <option value="asc">A → Z</option><option value="desc">Z → A</option>
          </select>
          <button type="button" class="btn btn-outline btn-sm" aria-expanded={advanced} onClick={() => setAdvanced((open) => !open)}><i class="fas fa-sliders" aria-hidden="true"></i> Filters{activeCount ? ` (${activeCount})` : ''}</button>
        </div>
        {advanced ? (
          <>
            <div class="ag-filter-grid">
              <Field label="Country" value={filters.country} onInput={(value) => setFilters((c) => ({ ...c, country: value, state: '', lga: '' }))} options={countryOptions} />
              <Field label="State / region" value={filters.state} onInput={(value) => setFilters((c) => ({ ...c, state: value, lga: '' }))} options={choose(filters.country ? 'Any' : 'Choose a country first', regions)} disabled={!regions.length} />
              <Field label="LGA / district" value={filters.lga} onInput={set('lga')} options={choose(filters.state ? 'Any' : 'Choose a state first', subregions)} disabled={!subregions.length} />
              <Field label="Continent" value={filters.continent} onInput={set('continent')} options={choose('Any', meta.data?.continents ?? [])} />
              <Field label="African region" value={filters.africaRegion} onInput={set('africaRegion')} options={choose('Any', meta.data?.africa_regions ?? [])} />
              <Field label="Playing level" value={filters.level} onInput={set('level')} options={choose('Any', meta.data?.player_levels ?? [])} />
              <Field label="Position group" value={filters.positionCategory} onInput={(value) => setFilters((c) => ({ ...c, positionCategory: value, position: '' }))} options={choose('Any', Object.keys(meta.data?.position_categories ?? {}))} />
              <Field label="Position" value={filters.position} onInput={set('position')} options={choose('Any', positions)} />
              <Field label="Preferred foot" value={filters.foot} onInput={set('foot')} options={[{ value: '', label: 'Any' }, { value: 'Right', label: 'Right' }, { value: 'Left', label: 'Left' }, { value: 'Both', label: 'Both' }]} />
              {ranges.map(([label, minKey, maxKey, min, max]) => (
                <div class="form-group" key={label}>
                  <label>{label}</label>
                  <div class="ag-range">
                    <input type="number" inputMode="numeric" min={min} max={max} placeholder="Min" aria-label={`${label} minimum`} value={filters[minKey] as string} onInput={(event) => set(minKey)(event.currentTarget.value as never)} />
                    <input type="number" inputMode="numeric" min={min} max={max} placeholder="Max" aria-label={`${label} maximum`} value={filters[maxKey as keyof Filters] as string} onInput={(event) => set(maxKey as keyof Filters)(event.currentTarget.value as never)} />
                  </div>
                </div>
              ))}
              <Field label="Goals (at least)" type="number" value={filters.goalsMin} onInput={set('goalsMin')} min={0} inputMode="numeric" />
              <Field label="Assists (at least)" type="number" value={filters.assistsMin} onInput={set('assistsMin')} min={0} inputMode="numeric" />
              <Field label="Matches (at least)" type="number" value={filters.matchesMin} onInput={set('matchesMin')} min={0} inputMode="numeric" />
              <Field label="Rating (at least)" type="number" value={filters.ratingMin} onInput={set('ratingMin')} min={0} max={10} inputMode="decimal" />
            </div>
            <div class="btn-row" style="margin-top:.75rem;align-items:center;">
              <label class="ag-check"><input type="checkbox" checked={filters.freeOnly} onChange={(event) => set('freeOnly')(event.currentTarget.checked)} /> Only players without a running contract</label>
              <span style="flex:1;"></span>
              <button type="button" class="btn btn-ghost btn-sm" onClick={reset}>Clear all</button>
              <button type="submit" class="btn btn-primary btn-sm"><i class="fas fa-check" aria-hidden="true"></i> Apply filters</button>
            </div>
          </>
        ) : null}
      </form>

      {result.error && result.data ? <Stale error={result.error} onRetry={() => setAttempt((n) => n + 1)} /> : null}
      {!result.data ? (
        result.error
          ? <div class="card"><EmptyState tone="error" title="Players could not be loaded" hint={result.error} onRetry={() => setAttempt((n) => n + 1)} /></div>
          : <EnejiLoader label="Searching players…" />
      ) : !players.length ? (
        <div class="card"><EmptyState icon="fa-user-slash" title="No player matches these filters" hint="Widen the filters or clear them to see every registered player.">
          {activeCount || applied.q ? <button type="button" class="btn btn-outline btn-sm" style="margin-top:.6rem;" onClick={reset}>Clear filters</button> : null}
        </EmptyState></div>
      ) : (
        <>
          <div class="ag-result-bar" aria-live="polite">
            <span>{result.data.total.toLocaleString()} player{result.data.total === 1 ? '' : 's'} found{applied.freeOnly ? ` · ${players.length} on this page without a running contract` : ''}</span>
            {result.loading ? <span><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Updating…</span> : null}
          </div>
          <div class="ag-grid" aria-busy={result.loading}>
            {players.map((player) => (
              <PlayerCard key={player.id} player={player}>
                <a class="btn btn-outline btn-sm" href={`/player-profile?id=${encodeURIComponent(player.id)}`} target="_blank" rel="noopener"><i class="fas fa-id-card" aria-hidden="true"></i> Profile</a>
                {player.pendingProposalId
                  ? <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setCancel(player)}><i class="fas fa-ban" aria-hidden="true"></i> Cancel proposal</button>
                  : <button type="button" class="btn btn-primary btn-sm" onClick={() => setProposal(player)}><i class="fas fa-paper-plane" aria-hidden="true"></i> Send proposal</button>}
              </PlayerCard>
            ))}
          </div>
          {pages > 1 ? (
            <nav class="ag-pager" aria-label="Search result pages">
              <button type="button" class="btn btn-outline btn-sm" disabled={page <= 1 || result.loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span>Page {page} of {pages}</span>
              <button type="button" class="btn btn-outline btn-sm" disabled={!result.data.hasMore || result.loading} onClick={() => setPage((p) => p + 1)}>Next</button>
            </nav>
          ) : null}
        </>
      )}

      {proposal ? <ProposalModal player={proposal} onClose={() => setProposal(null)} onSent={() => setProposal(null)} /> : null}
      {cancel ? (
        <ConfirmDialog title="Cancel this proposal?" icon="fa-ban" danger busy={cancelling} confirmLabel="Cancel proposal"
          message={`${cancel.name || 'The player'} will be told that you withdrew your proposal. You can send a new one afterwards.`}
          onConfirm={confirmCancel} onCancel={() => setCancel(null)} />
      ) : null}
    </>
  );
}
