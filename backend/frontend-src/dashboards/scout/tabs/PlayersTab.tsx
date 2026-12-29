/** Find Players — search every registered player by profile, location and representation. */
import { POSITION_CODES } from '../lib/positions';
import { useState } from 'preact/hooks';
import { searchApi } from '../api';
import PlayerCard from '../components/PlayerCard';
import PlayerSheet from '../components/PlayerSheet';
import ResultFrame from '../components/ResultFrame';
import { Field, SectionHead } from '../components/ui';
import { toPlayer } from '../lib/normalize';
import { useRegions } from '../state/useRegions';
import { useSearch } from '../state/useSearch';
import type { ScoutPlayer } from '../types';
import { useLevelNames } from '../components/CataloguePicker';

const EMPTY = { q: '', position: '', category: '', foot: '', nationality: '', country: '', state: '', city: '', ageMin: '', ageMax: '', heightMin: '', heightMax: '', hasAgent: '', hasContract: '' };
const POSITIONS = POSITION_CODES;
const any = (label: string, values: string[]) => [{ value: '', label }, ...values.map((value) => ({ value, label: value }))];
const YES_NO = (yes: string, no: string) => [{ value: '', label: 'Any' }, { value: 'true', label: yes }, { value: 'false', label: no }];
const PAGE_SIZE = 24;

export default function PlayersTab({ active }: { active: boolean }) {
  const levels = useLevelNames('player');
  const search = useSearch<typeof EMPTY, ScoutPlayer>(EMPTY, async (f, page, signal) => {
    const data = await searchApi.players({
      q: f.q.trim(), position: f.position, category: f.category, foot: f.foot, nationality: f.nationality.trim(), country: f.country, state: f.state, lga: f.city,
      age_min: f.ageMin, age_max: f.ageMax, height_min: f.heightMin, height_max: f.heightMax, has_agent: f.hasAgent, has_contract: f.hasContract,
      page, per_page: PAGE_SIZE,
    }, signal);
    return { rows: (data.players || []).map(toPlayer), total: Number(data.total) || 0, page: Number(data.page) || page, pages: Number(data.pages) || 1 };
  }, active);
  const { filters, set, setFilters } = search;
  const { countries, regions, subregions } = useRegions(filters.country, filters.state);
  const [advanced, setAdvanced] = useState(false);
  const [open, setOpen] = useState<ScoutPlayer | null>(null);
  const ageError = filters.ageMin && filters.ageMax && Number(filters.ageMin) > Number(filters.ageMax) ? 'Minimum is above maximum.' : '';

  return (
    <>
      <form class="card" onSubmit={search.apply}>
        <SectionHead title="Find players" icon="fa-user-group" note="Star a player to follow them, or add up to four to a side-by-side comparison." />
        <div class="sc-search">
          <input type="search" value={filters.q} placeholder="Name, club or player ID" aria-label="Search players" onInput={(event) => set('q')(event.currentTarget.value)} />
          <select value={filters.position} aria-label="Position" onChange={(event) => set('position')(event.currentTarget.value)}>
            <option value="">Any position</option>{POSITIONS.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
          <button type="button" class="btn btn-outline btn-sm" aria-expanded={advanced} onClick={() => setAdvanced((value) => !value)}><i class="fas fa-sliders" aria-hidden="true"></i> Filters{search.activeCount ? ` (${search.activeCount})` : ''}</button>
          <button type="submit" class="btn btn-primary btn-sm"><i class="fas fa-magnifying-glass" aria-hidden="true"></i> Search</button>
        </div>
        {advanced ? (
          <>
            <div class="sc-filter-grid">
              <Field label="Playing level" value={filters.category} onInput={set('category')} options={any('Any', levels.names)} />
              <Field label="Preferred foot" value={filters.foot} onInput={set('foot')} options={any('Any', ['Right', 'Left', 'Both'])} />
              <Field label="Nationality" value={filters.nationality} onInput={set('nationality')} placeholder="e.g. Nigerian" maxLength={60} />
              <Field label="Country" value={filters.country} onInput={(value) => setFilters((c) => ({ ...c, country: value, state: '', city: '' }))} options={[{ value: '', label: 'Any country' }, ...countries]} />
              <Field label="State / region" value={filters.state} onInput={(value) => setFilters((c) => ({ ...c, state: value, city: '' }))} options={any(filters.country ? 'Any' : 'Choose a country first', regions)} disabled={!regions.length} />
              <Field label="LGA / district" value={filters.city} onInput={set('city')} options={any(filters.state ? 'Any' : 'Choose a state first', subregions)} disabled={!subregions.length} />
              <Field label="Age from" type="number" value={filters.ageMin} onInput={set('ageMin')} min={10} max={60} inputMode="numeric" />
              <Field label="Age to" type="number" value={filters.ageMax} onInput={set('ageMax')} min={10} max={60} inputMode="numeric" error={ageError || undefined} />
              <Field label="Height from (cm)" type="number" value={filters.heightMin} onInput={set('heightMin')} min={100} max={230} inputMode="numeric" />
              <Field label="Height to (cm)" type="number" value={filters.heightMax} onInput={set('heightMax')} min={100} max={230} inputMode="numeric" />
              <Field label="Representation" value={filters.hasAgent} onInput={set('hasAgent')} options={YES_NO('Has an agent', 'No agent')} />
              <Field label="Contract" value={filters.hasContract} onInput={set('hasContract')} options={YES_NO('Under contract', 'Without contract')} />
            </div>
            <div class="btn-row" style="margin-top:.75rem;justify-content:flex-end;">
              <button type="button" class="btn btn-ghost btn-sm" onClick={search.reset}>Clear all</button>
              <button type="submit" class="btn btn-primary btn-sm" disabled={!!ageError}><i class="fas fa-check" aria-hidden="true"></i> Apply filters</button>
            </div>
          </>
        ) : null}
      </form>
      <ResultFrame result={search.result} noun="player" page={search.page} onPage={search.setPage} onRetry={search.retry} onReset={search.reset} filtered={!!search.activeCount || !!search.applied.q}>
        {(rows) => rows.map((player) => <PlayerCard key={player.id} player={player} onOpen={() => setOpen(player)} />)}
      </ResultFrame>
      {open ? <PlayerSheet player={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
