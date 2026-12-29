/** Country → state → LGA lists from the server's location module, for the search filters. */
import { useEffect, useState } from 'preact/hooks';
import { locationApi } from '../api';
import type { Dict } from '../types';

const names = (list: unknown): string[] => (Array.isArray(list) ? list.map((item) => (typeof item === 'string' ? item : String((item as Dict)?.name ?? ''))).filter(Boolean) : []);

export function useRegions(country: string, state: string) {
  const [countries, setCountries] = useState<{ value: string; label: string }[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [subregions, setSubregions] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    locationApi.countries(controller.signal)
      .then((data) => setCountries(((data.countries || []) as Dict[]).map((item) => ({ value: String(item.code), label: String(item.name) })).sort((a, b) => a.label.localeCompare(b.label))))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  useEffect(() => {
    setRegions([]);
    if (!country) return undefined;
    const controller = new AbortController();
    locationApi.regions(country, controller.signal).then((data) => setRegions(names(data.regions))).catch(() => undefined);
    return () => controller.abort();
  }, [country]);
  useEffect(() => {
    setSubregions([]);
    if (!country || !state) return undefined;
    const controller = new AbortController();
    locationApi.subregions(country, state, controller.signal).then((data) => setSubregions(names(data.subregions))).catch(() => undefined);
    return () => controller.abort();
  }, [country, state]);
  return { countries, regions, subregions };
}
