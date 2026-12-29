/** Find Clubs — search registered clubs by name, level and location. */
import { useState } from 'preact/hooks';
import { searchApi } from '../api';
import ClubSheet from '../components/ClubSheet';
import ResultFrame from '../components/ResultFrame';
import { Avatar, Field, SectionHead, Tag } from '../components/ui';
import { titleCase } from '../lib/format';
import { placeOf, toClub } from '../lib/normalize';
import { useRegions } from '../state/useRegions';
import { useSearch } from '../state/useSearch';
import type { ScoutClub } from '../types';
import { useLevelNames } from '../components/CataloguePicker';

const EMPTY = { q: '', category: '', country: '', state: '', city: '' };
const any = (label: string, values: string[]) => [{ value: '', label }, ...values.map((value) => ({ value, label: value }))];

export default function ClubsTab({ active }: { active: boolean }) {
  const levels = useLevelNames('club');
  const search = useSearch<typeof EMPTY, ScoutClub>(EMPTY, async (f, page, signal) => {
    const data = await searchApi.clubs({ q: f.q.trim(), category: f.category, country: f.country, state: f.state, lga: f.city, page, per_page: 24 }, signal);
    return { rows: (data.clubs || []).map(toClub), total: Number(data.total) || 0, page: Number(data.page) || page, pages: Number(data.pages) || 1 };
  }, active);
  const { filters, set, setFilters } = search;
  const { countries, regions, subregions } = useRegions(filters.country, filters.state);
  const [open, setOpen] = useState<ScoutClub | null>(null);

  return (
    <>
      <form class="card" onSubmit={search.apply}>
        <SectionHead title="Find clubs" icon="fa-shield-halved" note="Open a club to see its recorded numbers, request a background check or write an analysis." />
        <div class="sc-search">
          <input type="search" value={filters.q} placeholder="Club name, nickname or ID" aria-label="Search clubs" onInput={(event) => set('q')(event.currentTarget.value)} />
          <button type="submit" class="btn btn-primary btn-sm"><i class="fas fa-magnifying-glass" aria-hidden="true"></i> Search</button>
          {search.activeCount ? <button type="button" class="btn btn-ghost btn-sm" onClick={search.reset}>Clear filters</button> : null}
        </div>
        <div class="sc-filter-grid">
          <Field label="Level" value={filters.category} onInput={set('category')} options={any('Any', levels.names)} />
          <Field label="Country" value={filters.country} onInput={(value) => setFilters((c) => ({ ...c, country: value, state: '', city: '' }))} options={[{ value: '', label: 'Any country' }, ...countries]} />
          <Field label="State / region" value={filters.state} onInput={(value) => setFilters((c) => ({ ...c, state: value, city: '' }))} options={any(filters.country ? 'Any' : 'Choose a country first', regions)} disabled={!regions.length} />
          <Field label="LGA / district" value={filters.city} onInput={set('city')} options={any(filters.state ? 'Any' : 'Choose a state first', subregions)} disabled={!subregions.length} />
        </div>
      </form>
      <ResultFrame result={search.result} noun="club" page={search.page} onPage={search.setPage} onRetry={search.retry} onReset={search.reset} filtered={!!search.activeCount || !!search.applied.q}>
        {(rows) => rows.map((club) => (
          <article key={club.id} class="card sc-pcard">
            <div class="sc-pcard__head">
              <Avatar name={club.name} photo={club.logo} size={52} square />
              <div class="sc-pcard__id">
                <button type="button" class="sc-link sc-pcard__name" style="text-align:left;text-decoration:none;" onClick={() => setOpen(club)}>{club.name}</button>
                <span class="sc-pcard__sub">{[club.nickname, club.league].filter(Boolean).join(' · ') || 'Football club'}</span>
                <span class="sc-pcard__sub sc-mono">{club.id}</span>
              </div>
            </div>
            <div class="sc-chips">
              {club.category ? <Tag tone="blue">{titleCase(club.category)}</Tag> : null}
              {club.verified ? <Tag tone="green" icon="fa-circle-check">Verified</Tag> : null}
              {club.founded ? <span class="sc-chip">Founded {club.founded}</span> : null}
            </div>
            {placeOf(club) ? <div class="sc-pcard__sub"><i class="fas fa-location-dot" aria-hidden="true"></i> {placeOf(club)}</div> : null}
            <div class="sc-pcard__foot"><button type="button" class="btn btn-outline btn-sm" onClick={() => setOpen(club)}><i class="fas fa-eye" aria-hidden="true"></i> View club</button></div>
          </article>
        ))}
      </ResultFrame>
      {open ? <ClubSheet club={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
