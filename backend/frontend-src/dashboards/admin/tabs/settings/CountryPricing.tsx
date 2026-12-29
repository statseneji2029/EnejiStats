/** Country pricing — a multiplier per country applied to every Naira price; edit one country or a whole region. */
import { useMemo, useState } from 'preact/hooks';
import { settingsApi } from '../../api';
import { Live } from '../../components/ui';
import { fmtCount, listOf } from '../../lib/format';
import { useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';
import { Group, isNumber, NumCell, type EditorProps } from './shared';

interface Country { code: string; name: string; default: number; regions: string[]; }

export default function CountryPricing({ draft, change, active }: EditorProps & { active: boolean }) {
  const overrides = (draft.country_multipliers ?? {}) as Dict<number | null>;
  const [region, setRegion] = useState('');
  const [search, setSearch] = useState('');
  const [bulk, setBulk] = useState<number | null>(null);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await settingsApi.countries(signal);
    return { countries: listOf<Country>(response, ['countries']), regions: Object.keys((response.region_groups || {}) as Dict) };
  }, [], active);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (data?.countries ?? []).filter((country) => (!region || country.regions.includes(region)) && (!term || country.name.toLowerCase().includes(term) || country.code.toLowerCase() === term));
  }, [data, region, search]);
  const overridden = Object.keys(overrides).length;
  const setOne = (code: string, value: number | null) => change(['country_multipliers'], { ...overrides, [code]: value });
  const reset = (code: string) => { const next = { ...overrides }; delete next[code]; change(['country_multipliers'], next); };
  const applyBulk = () => {
    if (!isNumber(bulk, 0.01) || bulk > 100) return;
    const next = { ...overrides };
    rows.forEach((country) => { next[country.code] = bulk; });
    change(['country_multipliers'], next);
  };
  const resetShown = () => { const next = { ...overrides }; rows.forEach((country) => delete next[country.code]); change(['country_multipliers'], next); };

  return (
    <Group title="Country multipliers" note={`Every price is multiplied by the customer's country multiplier (1 = the Naira price as set). ${fmtCount(overridden)} ${overridden === 1 ? 'country has' : 'countries have'} a custom multiplier.`}>
      <Live loading={loading} error={error} onRetry={reload} label="Loading countries…" hasData={!!data}>
        <div class="toolbar">
          <select class="ad-select" aria-label="Region" value={region} onChange={(event) => setRegion(event.currentTarget.value)}>
            <option value="">All regions</option>
            {(data?.regions ?? []).map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <div class="toolbar__search">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" value={search} placeholder="Search country" aria-label="Search country" onInput={(event) => setSearch(event.currentTarget.value)} />
          </div>
        </div>
        <div class="bulk">
          <span>Set all <strong>{rows.length}</strong> {region || 'listed'} {rows.length === 1 ? 'country' : 'countries'} to</span>
          <NumCell label="Multiplier for the listed countries" value={bulk} min={0.01} max={100} step={0.05} optional onChange={setBulk} />
          <button type="button" class="btn btn-outline btn-sm" disabled={!rows.length || !isNumber(bulk, 0.01) || bulk > 100} onClick={applyBulk}>Apply</button>
          <button type="button" class="btn btn-ghost btn-sm" disabled={!rows.some((country) => country.code in overrides)} onClick={resetShown}>Reset listed to default</button>
        </div>
        <div class="table-scroll table-scroll--tall">
          <table class="price-table">
            <caption class="sr-only">Country multipliers</caption>
            <thead><tr><th scope="col">Country</th><th scope="col">Region</th><th scope="col">Default</th><th scope="col">Multiplier</th><th scope="col"><span class="sr-only">Reset</span></th></tr></thead>
            <tbody>
              {rows.map((country) => {
                const custom = country.code in overrides;
                return (
                  <tr key={country.code} class={custom ? 'is-custom' : undefined}>
                    <th scope="row">{country.name} <small class="ad-mono">{country.code}</small></th>
                    <td class="ad-muted">{country.regions.join(', ') || '—'}</td>
                    <td class="ad-muted">× {country.default}</td>
                    <td><NumCell label={`${country.name} multiplier`} value={custom ? overrides[country.code] : country.default} min={0.01} max={100} step={0.05} onChange={(value) => setOne(country.code, value)} /></td>
                    <td>{custom ? <button type="button" class="btn btn-ghost btn-sm" onClick={() => reset(country.code)}>Reset</button> : <span class="ad-muted">Default</span>}</td>
                  </tr>
                );
              })}
              {!rows.length ? <tr><td colSpan={5} class="ad-muted">No country matches.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </Live>
    </Group>
  );
}
