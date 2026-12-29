/**
 * DiscoverTab — find registered players who have no pending or active content
 * management relationship, filter them by location, level, position, physical and
 * performance figures, and send a management agreement for the player to approve.
 * Results come from GET /content-manager/search-players.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../api';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { plural, titleCase } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import { POSITION_GROUPS } from '../lib/positions';
import type { DiscoverPlayer } from '../types';
import { Dir } from './matchcentre/logic';
import { useLevelNames } from '../components/CataloguePicker';

const PAGE_SIZE = 20;
const CONTINENTS = ['Africa', 'Europe', 'Asia', 'North America', 'South America', 'Oceania'];
const AFRICA_REGIONS = ['West Africa', 'East Africa', 'North Africa', 'Central Africa', 'Southern Africa'];
const POSITION_CATEGORIES: string[] = POSITION_GROUPS.map(([category]) => category);
const FEET = ['Right', 'Left', 'Both'];
/** [query key, label, unit] — sent as `<key>_min` / `<key>_max`. */
const PHYSICAL: [string, string, string][] = [['age', 'Age', 'years'], ['height', 'Height', 'cm'], ['weight', 'Weight', 'kg']];
const PERFORMANCE: [string, string, string][] = [['goals', 'Goals', ''], ['assists', 'Assists', ''], ['matches', 'Matches played', ''], ['rating', 'Average rating', ''], ['pass_accuracy', 'Pass accuracy', '%'], ['clean_sheets', 'Clean sheets', ''], ['tackles', 'Tackles', ''], ['interceptions', 'Interceptions', '']];
const SORTS: [string, string][] = [['name', 'Name'], ['nationality', 'Nationality'], ['position', 'Position'], ['category', 'Level']];

interface Country { code: string; name: string; }
interface Filters {
  q: string; continents: string[]; africa_regions: string[]; countries: Country[]; state: string; lga: string;
  levels: string[]; position_categories: string[]; positions: string[]; preferred_foot: string;
  ranges: Record<string, string>; sort_by: string; sort_order: 'asc' | 'desc';
}
const BLANK: Filters = { q: '', continents: [], africa_regions: [], countries: [], state: '', lga: '', levels: [], position_categories: [], positions: [], preferred_foot: '', ranges: {}, sort_by: 'name', sort_order: 'asc' };

const toggleIn = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
const countActive = (f: Filters) => (f.q.trim() ? 1 : 0) + f.continents.length + f.africa_regions.length + f.countries.length + (f.state ? 1 : 0) + (f.lga ? 1 : 0)
  + f.levels.length + f.position_categories.length + f.positions.length + (f.preferred_foot ? 1 : 0) + Object.values(f.ranges).filter((v) => v !== '').length;

const toParams = (f: Filters, page: number): URLSearchParams => {
  const params = new URLSearchParams();
  if (f.q.trim()) params.set('q', f.q.trim());
  f.continents.forEach((v) => params.append('continents', v));
  f.africa_regions.forEach((v) => params.append('africa_regions', v));
  // Player records store a country as a name or as an ISO code; both are sent so either matches.
  f.countries.forEach((c) => { params.append('countries', c.name); params.append('countries', c.code); });
  if (f.state) params.append('states', f.state);
  if (f.lga) params.append('lgas', f.lga);
  f.levels.forEach((v) => params.append('levels', v));
  f.position_categories.forEach((v) => params.append('position_categories', v));
  f.positions.forEach((v) => params.append('positions', v));
  if (f.preferred_foot) params.set('preferred_foot', f.preferred_foot);
  Object.entries(f.ranges).forEach(([key, value]) => { if (value !== '' && Number.isFinite(Number(value))) params.set(key, value); });
  params.set('sort_by', f.sort_by);
  params.set('sort_order', f.sort_order);
  params.set('page', String(page));
  params.set('page_size', String(PAGE_SIZE));
  return params;
};

function Chips({ label, options, selected, onToggle }: { label: string; options: [string, string][]; selected: string[]; onToggle: (value: string) => void }) {
  return (
    <div class="cm-filter-group" role="group" aria-label={label}>
      <div class="cm-filter-label">{label}</div>
      <div class="filter-bar">
        {options.map(([value, text]) => <button key={value} type="button" class={`filter-btn ${selected.includes(value) ? 'active' : ''}`} aria-pressed={selected.includes(value)} onClick={() => onToggle(value)}>{text}</button>)}
      </div>
    </div>
  );
}
const pairs = (values: string[]): [string, string][] => values.map((v) => [v, v]);

export default function DiscoverTab({ active }: { active: boolean }) {
  const levels = useLevelNames('player');
  const { data, openReport, openAgreement } = useDashboard();
  const [draft, setDraft] = useState<Filters>(BLANK);
  const [applied, setApplied] = useState<Filters>(BLANK);
  const [page, setPage] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);
  const [showPerformance, setShowPerformance] = useState(false);
  const [countries, setCountries] = useState<Country[]>([]);
  const [regions, setRegions] = useState<{ list: string[]; label: string }>({ list: [], label: 'State / Region' });
  const [subregions, setSubregions] = useState<{ list: string[]; label: string }>({ list: [], label: 'LGA / District' });
  const [result, setResult] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; players: DiscoverPlayer[]; total: number; message?: string }>({ status: 'idle', players: [], total: 0 });
  const [attempt, setAttempt] = useState(0);
  const started = useRef(false);

  useEffect(() => { Dir.countries().then((list: Country[]) => setCountries([...list].sort((a, b) => a.name.localeCompare(b.name)))).catch(() => { /* the country filter is simply unavailable */ }); }, []);

  // State and LGA lists are offered when exactly one country is chosen.
  const onlyCountry = draft.countries.length === 1 ? draft.countries[0].code : '';
  useEffect(() => {
    if (!onlyCountry) { setRegions({ list: [], label: 'State / Region' }); return undefined; }
    let live = true;
    Dir.regions(onlyCountry).then((d: { regions: string[]; label: string }) => { if (live) setRegions({ list: d.regions, label: d.label }); }).catch(() => { if (live) setRegions({ list: [], label: 'State / Region' }); });
    return () => { live = false; };
  }, [onlyCountry]);
  useEffect(() => {
    if (!onlyCountry || !draft.state) { setSubregions({ list: [], label: 'LGA / District' }); return undefined; }
    let live = true;
    Dir.subregions(onlyCountry, draft.state).then((d: { subregions: string[]; label: string }) => { if (live) setSubregions({ list: d.subregions, label: d.label }); }).catch(() => { if (live) setSubregions({ list: [], label: 'LGA / District' }); });
    return () => { live = false; };
  }, [onlyCountry, draft.state]);

  // Agreements sent or withdrawn elsewhere change who is listed here.
  const agreementsKey = useMemo(() => data.contracts.map((c) => `${c.contract_id}:${c.status}`).join('|'), [data.contracts]);

  useEffect(() => {
    if (!active && !started.current) return undefined;   // the first search waits until the tab is opened
    started.current = true;
    const controller = new AbortController();
    setResult((r) => ({ ...r, status: 'loading' }));
    cmApi.searchPlayers(toParams(applied, page), controller.signal)
      .then((r) => setResult({ status: 'ready', players: Array.isArray(r?.players) ? r.players : [], total: Number(r?.total) || 0 }))
      .catch((error) => { if (!controller.signal.aborted) setResult({ status: 'error', players: [], total: 0, message: error instanceof ApiError ? error.message : 'The search could not be completed.' }); });
    return () => controller.abort();
  }, [applied, page, attempt, agreementsKey, active && !started.current]);

  const apply = (next: Filters = draft) => { setApplied(next); setPage(1); };
  const clearAll = () => { setDraft(BLANK); apply(BLANK); };
  const patch = (change: Partial<Filters>) => setDraft((f) => ({ ...f, ...change }));
  const setRange = (key: string, value: string) => setDraft((f) => ({ ...f, ranges: { ...f.ranges, [key]: value } }));
  const addCountry = (code: string) => {
    const country = countries.find((c) => c.code === code);
    if (!country || draft.countries.some((c) => c.code === code)) return;
    patch({ countries: [...draft.countries, country], state: '', lga: '' });
  };
  const activeCount = countActive(applied);
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  /** Applied filters as removable chips. */
  const appliedChips: [string, () => void][] = [
    ...applied.continents.map((v): [string, () => void] => [v, () => removeApplied({ continents: applied.continents.filter((x) => x !== v) })]),
    ...applied.africa_regions.map((v): [string, () => void] => [v, () => removeApplied({ africa_regions: applied.africa_regions.filter((x) => x !== v) })]),
    ...applied.countries.map((c): [string, () => void] => [c.name, () => removeApplied({ countries: applied.countries.filter((x) => x.code !== c.code), state: '', lga: '' })]),
    ...(applied.state ? [[`${regions.label}: ${applied.state}`, () => removeApplied({ state: '', lga: '' })] as [string, () => void]] : []),
    ...(applied.lga ? [[`${subregions.label}: ${applied.lga}`, () => removeApplied({ lga: '' })] as [string, () => void]] : []),
    ...applied.levels.map((v): [string, () => void] => [v, () => removeApplied({ levels: applied.levels.filter((x) => x !== v) })]),
    ...applied.position_categories.map((v): [string, () => void] => [v, () => removeApplied({ position_categories: applied.position_categories.filter((x) => x !== v) })]),
    ...applied.positions.map((v): [string, () => void] => [`Position: ${v}`, () => removeApplied({ positions: applied.positions.filter((x) => x !== v) })]),
    ...(applied.preferred_foot ? [[`${applied.preferred_foot} foot`, () => removeApplied({ preferred_foot: '' })] as [string, () => void]] : []),
    ...Object.entries(applied.ranges).filter(([, v]) => v !== '').map(([key, value]): [string, () => void] => [`${titleCase(key.replace(/_(min|max)$/, ''))} ${key.endsWith('_min') ? '≥' : '≤'} ${value}`, () => removeApplied({ ranges: { ...applied.ranges, [key]: '' } })]),
  ];
  function removeApplied(change: Partial<Filters>) { const next = { ...applied, ...change }; setDraft(next); apply(next); }

  const rangeInputs = (rows: [string, string, string][]) => (
    <div class="cm-range-grid">
      {rows.map(([key, label, unit]) => (
        <div key={key} class="cm-range">
          <span class="cm-filter-label">{label}{unit ? ` (${unit})` : ''}</span>
          <div class="cm-range__pair">
            <input type="number" inputMode="decimal" min="0" placeholder="Min" aria-label={`${label} minimum`} value={draft.ranges[`${key}_min`] ?? ''} onInput={(e) => setRange(`${key}_min`, e.currentTarget.value)} />
            <span aria-hidden="true">–</span>
            <input type="number" inputMode="decimal" min="0" placeholder="Max" aria-label={`${label} maximum`} value={draft.ranges[`${key}_max`] ?? ''} onInput={(e) => setRange(`${key}_max`, e.currentTarget.value)} />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div>
      <section class="card" aria-labelledby="cm-discover-title">
        <div class="card-title"><span id="cm-discover-title"><i class="fas fa-compass"></i> Find Players</span>{result.status === 'ready' ? <span class="count-pill">{result.total.toLocaleString()}</span> : null}</div>
        <div class="mc-sub">Registered players with no pending or active content management relationship. Sending an agreement is a formal request: the player must approve it before they join your portfolio.</div>

        <form class="cm-discover-bar" role="search" onSubmit={(e) => { e.preventDefault(); apply(); }}>
          <input class="mc-search" type="search" aria-label="Search players" placeholder="Search by name, club, nationality or player ID…" value={draft.q} onInput={(e) => patch({ q: e.currentTarget.value })} />
          <button type="button" class={`btn btn-outline btn-sm ${panelOpen ? 'is-open' : ''}`} aria-expanded={panelOpen} aria-controls="cm-discover-filters" onClick={() => setPanelOpen((o) => !o)}>
            <i class="fas fa-sliders" aria-hidden="true"></i> Filters{activeCount ? <span class="count-pill">{activeCount}</span> : null}
          </button>
          <button type="submit" class="btn btn-primary btn-sm"><i class="fas fa-magnifying-glass" aria-hidden="true"></i> Search</button>
        </form>

        {panelOpen ? (
          <div id="cm-discover-filters" class="cm-filter-panel">
            <div class="form-sec">
              <div class="form-sec-title"><i class="fas fa-earth-africa" aria-hidden="true"></i> Location</div>
              <Chips label="Continent" options={pairs(CONTINENTS)} selected={draft.continents} onToggle={(v) => patch({ continents: toggleIn(draft.continents, v) })} />
              <Chips label="Africa region" options={pairs(AFRICA_REGIONS)} selected={draft.africa_regions} onToggle={(v) => patch({ africa_regions: toggleIn(draft.africa_regions, v) })} />
              <div class="mc-grid">
                <div class="fg">
                  <label class="fl" for="cm-disc-country">Countries</label>
                  <select id="cm-disc-country" class="fc" value="" disabled={!countries.length} onChange={(e) => { addCountry(e.currentTarget.value); e.currentTarget.value = ''; }}>
                    <option value="">{countries.length ? 'Add a country…' : 'Countries unavailable'}</option>
                    {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </select>
                  {draft.countries.length ? <div class="cm-tags">{draft.countries.map((c) => <span key={c.code} class="chip chip-blue">{c.name}<button type="button" aria-label={`Remove ${c.name}`} onClick={() => patch({ countries: draft.countries.filter((x) => x.code !== c.code), state: '', lga: '' })}><i class="fas fa-xmark" aria-hidden="true"></i></button></span>)}</div> : null}
                </div>
                {onlyCountry && regions.list.length ? (
                  <div class="fg">
                    <label class="fl" for="cm-disc-state">{regions.label}</label>
                    <select id="cm-disc-state" class="fc" value={draft.state} onChange={(e) => patch({ state: e.currentTarget.value, lga: '' })}>
                      <option value="">Any</option>{regions.list.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                ) : null}
                {onlyCountry && draft.state && subregions.list.length ? (
                  <div class="fg">
                    <label class="fl" for="cm-disc-lga">{subregions.label}</label>
                    <select id="cm-disc-lga" class="fc" value={draft.lga} onChange={(e) => patch({ lga: e.currentTarget.value })}>
                      <option value="">Any</option>{subregions.list.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                ) : null}
              </div>
            </div>

            <div class="form-sec">
              <div class="form-sec-title"><i class="fas fa-layer-group" aria-hidden="true"></i> Level & position</div>
              <Chips label="Player level" options={pairs(levels.names)} selected={draft.levels} onToggle={(v) => patch({ levels: toggleIn(draft.levels, v) })} />
              <Chips label="Position category" options={pairs(POSITION_CATEGORIES)} selected={draft.position_categories} onToggle={(v) => patch({ position_categories: toggleIn(draft.position_categories, v) })} />
              {POSITION_GROUPS.map(([group, list]) => <Chips key={group} label={`${group} positions`} options={pairs(list)} selected={draft.positions} onToggle={(v) => patch({ positions: toggleIn(draft.positions, v) })} />)}
              <Chips label="Preferred foot" options={pairs(FEET)} selected={draft.preferred_foot ? [draft.preferred_foot] : []} onToggle={(v) => patch({ preferred_foot: draft.preferred_foot === v ? '' : v })} />
            </div>

            <div class="form-sec">
              <div class="form-sec-title"><i class="fas fa-ruler-vertical" aria-hidden="true"></i> Physical</div>
              {rangeInputs(PHYSICAL)}
            </div>

            <div class="form-sec">
              <button type="button" class="form-sec-title cm-toggle-title" aria-expanded={showPerformance} onClick={() => setShowPerformance((o) => !o)}>
                <span><i class="fas fa-chart-line" aria-hidden="true"></i> Performance</span><i class={`fas fa-chevron-${showPerformance ? 'up' : 'down'}`} aria-hidden="true"></i>
              </button>
              {showPerformance ? rangeInputs(PERFORMANCE) : <div class="fhint">Filter by goals, assists, matches, rating, pass accuracy, clean sheets, tackles and interceptions.</div>}
            </div>

            <div class="form-sec">
              <div class="form-sec-title"><i class="fas fa-arrow-down-a-z" aria-hidden="true"></i> Sort results</div>
              <div class="cm-sort-row">
                <select class="fc" aria-label="Sort by" value={draft.sort_by} onChange={(e) => patch({ sort_by: e.currentTarget.value })}>{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <div class="filter-bar" style="margin:0;">
                  {(['asc', 'desc'] as const).map((order) => <button key={order} type="button" class={`filter-btn ${draft.sort_order === order ? 'active' : ''}`} aria-pressed={draft.sort_order === order} onClick={() => patch({ sort_order: order })}>{order === 'asc' ? 'A–Z ↑' : 'Z–A ↓'}</button>)}
                </div>
              </div>
            </div>

            <div class="cm-filter-actions">
              <button type="button" class="btn btn-outline btn-sm danger" onClick={clearAll}><i class="fas fa-xmark" aria-hidden="true"></i> Clear all filters</button>
              <button type="button" class="btn btn-primary btn-sm" onClick={() => { apply(); setPanelOpen(false); }}><i class="fas fa-magnifying-glass" aria-hidden="true"></i> Apply & search</button>
            </div>
          </div>
        ) : null}

        {appliedChips.length ? (
          <div class="cm-tags cm-tags--applied" aria-label="Active filters">
            {appliedChips.map(([label, remove]) => <span key={label} class="chip chip-blue">{label}<button type="button" aria-label={`Remove filter ${label}`} onClick={remove}><i class="fas fa-xmark" aria-hidden="true"></i></button></span>)}
            <button type="button" class="mc-link" onClick={clearAll}>Clear all</button>
          </div>
        ) : null}

        {result.status === 'loading' || result.status === 'idle' ? <EnejiLoader variant="inline" label="Searching players…" /> : null}
        {result.status === 'error' ? <EmptyState tone="error" icon="fa-cloud-bolt" title="The search could not be completed" hint={result.message} onRetry={() => setAttempt((n) => n + 1)} /> : null}
        {result.status === 'ready' && !result.players.length ? <EmptyState icon="fa-magnifying-glass" title="No players match your search" hint={activeCount ? 'Remove a filter or two and search again.' : 'Every registered player already has a pending or active content management relationship.'} /> : null}
        {result.status === 'ready' && result.players.length ? (
          <>
            <div class="cm-result-count">{plural(result.total, 'player')} found{pages > 1 ? ` · page ${page} of ${pages}` : ''}</div>
            <div class="cm-discover-list">
              {result.players.map((p) => {
                const pending = p.contractStatus === 'pending';
                const stats = p.stats || {};
                const location = [p.city, p.lga, p.state, p.nationality || p.country].filter(Boolean).join(', ');
                const pills: [string, string][] = [];
                if (stats.matchesPlayed) pills.push(['Matches', String(stats.matchesPlayed)]);
                if (stats.totalGoals) pills.push(['Goals', String(stats.totalGoals)]);
                if (stats.totalAssists) pills.push(['Assists', String(stats.totalAssists)]);
                if (Number(stats.avgRating) > 0) pills.push(['Rating', Number(stats.avgRating).toFixed(1)]);
                if (Number(stats.avgPassAcc) > 0) pills.push(['Pass', `${Number(stats.avgPassAcc).toFixed(0)}%`]);
                return (
                  <article key={p.id} class="cm-discover" aria-label={p.name}>
                    <Avatar name={p.name} src={p.photoUrl} size={52} />
                    <div class="cm-discover__body">
                      <div class="cm-discover__name">{p.name}</div>
                      <div class="cm-discover__meta">{[p.position_display || p.position || p.position_category, p.club || 'Free agent'].filter(Boolean).join(' · ')}</div>
                      {location ? <div class="cm-discover__meta"><i class="fas fa-location-dot" aria-hidden="true"></i> {location}</div> : null}
                      <div class="cm-discover__chips">
                        {p.level ? <span class="chip chip-green">{titleCase(p.level)}</span> : null}
                        {p.age ? <span class="chip chip-grey">{p.age} yrs</span> : p.dob_visible === false && p.age_range ? <span class="chip chip-grey" title="This player hides their date of birth">Age {p.age_range}</span> : null}
                        {p.preferredFoot ? <span class="chip chip-grey">{titleCase(p.preferredFoot)} foot</span> : null}
                        {pending ? <span class="chip chip-amber"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Agreement pending</span> : null}
                        {pills.map(([label, value]) => <span key={label} class="cm-pill">{label} <b>{value}</b></span>)}
                      </div>
                    </div>
                    <div class="cm-discover__actions">
                      <button type="button" class={`btn btn-sm ${pending ? 'btn-outline' : 'btn-primary'}`} onClick={() => openAgreement(p)}>
                        <i class={`fas ${pending ? 'fa-hourglass-half' : 'fa-file-signature'}`} aria-hidden="true"></i> {pending ? 'View request' : 'Send agreement'}
                      </button>
                      <button type="button" class="btn btn-outline btn-sm" onClick={() => openReport(p)}><i class="fas fa-file-lines" aria-hidden="true"></i> Report</button>
                    </div>
                  </article>
                );
              })}
            </div>
            {pages > 1 ? (
              <nav class="pagination" aria-label="Search result pages">
                <button type="button" onClick={() => setPage((n) => Math.max(1, n - 1))} disabled={page === 1}>Previous</button>
                <span aria-live="polite">Page {page} of {pages}</span>
                <button type="button" onClick={() => setPage((n) => Math.min(pages, n + 1))} disabled={page >= pages}>Next</button>
              </nav>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}
