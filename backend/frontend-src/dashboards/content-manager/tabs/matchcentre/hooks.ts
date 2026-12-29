// @ts-nocheck — the same Match Centre hooks as the player and club dashboards.
/** Match Centre — hooks: clock, form state, locations, live pricing quotes, home venue, dismissed announcements. */
import { useState, useEffect, useCallback } from 'preact/hooks';
import { apiCall } from '../../api';
import {
  DEFAULT_REGION_LABEL, DEFAULT_SUBREGION_LABEL, DISMISS_KEY, lc, Dir, dirNorm, normalizeDirRow, searchRows, fetchDirRows,
} from './logic';

export const modalLock = (() => { let n = 0; return (d) => { n = Math.max(0, n + d); document.body.classList.toggle('modal-open', n > 0); }; })();
export const useModalLock = () => useEffect(() => { modalLock(1); return () => modalLock(-1); }, []);

export function useNow(ms = 15000) {
  const [n, setN] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return n;
}
export function useForm(initial) {
  const [form, setForm] = useState(initial);
  const patch = useCallback((changes) => setForm((f) => ({ ...f, ...changes })), []);
  return [form, patch, setForm];
}

/** Regions / subregions for a country (and region), protected against stale responses. */
export function useGeo(countryCode, region) {
  const [geo, setGeo] = useState({ regions: [], regionLabel: DEFAULT_REGION_LABEL, subregions: [], subregionLabel: DEFAULT_SUBREGION_LABEL });
  useEffect(() => {
    if (!countryCode) { setGeo((g) => ({ ...g, regions: [], regionLabel: DEFAULT_REGION_LABEL })); return undefined; }
    let alive = true;
    Dir.regions(countryCode)
      .then((d) => alive && setGeo((g) => ({ ...g, regions: d.regions, regionLabel: d.label })))
      .catch(() => alive && setGeo((g) => ({ ...g, regions: [] })));
    return () => { alive = false; };
  }, [countryCode]);
  useEffect(() => {
    if (!countryCode || !region) { setGeo((g) => ({ ...g, subregions: [], subregionLabel: DEFAULT_SUBREGION_LABEL })); return undefined; }
    let alive = true;
    Dir.subregions(countryCode, region)
      .then((d) => alive && setGeo((g) => ({ ...g, subregions: d.subregions, subregionLabel: d.label })))
      .catch(() => alive && setGeo((g) => ({ ...g, subregions: [] })));
    return () => { alive = false; };
  }, [countryCode, region]);
  return geo;
}
/** Token prices come entirely from the backend pricing module (the same source as the debit). Both prices are quoted
    up-front so ticking the heatmap box updates the total instantly. */
export function usePlayerQuotes(level) {
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ status: 'loading', base: 0, heat: 0, error: '' });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    const quote = (heatmap) => apiCall(`/public/pricing/player-stats-quote?${new URLSearchParams({ level, heatmap: String(heatmap) })}`);
    const totalOf = (d) => Number(d.total ?? (Number(d.base_cost) || 0) + (Number(d.heatmap_cost) || 0)) || 0;
    const t = setTimeout(() => {
      Promise.all([quote(false), quote(true)])
        .then(([b, hm]) => alive && setState({ status: 'ready', base: totalOf(b), heat: totalOf(hm), error: '' }))
        .catch((e) => alive && setState({ status: 'error', base: 0, heat: 0, error: e?.message || 'Could not load token cost' }));
    }, 150);
    return () => { alive = false; clearTimeout(t); };
  }, [level, nonce]);
  return { ...state, ready: state.status === 'ready', retry: () => setNonce((n) => n + 1) };
}
/** Player prices for every level among the selected players (one quote pair per level, from the pricing module). */
export function useLevelQuotes(levels) {
  const key = [...new Set(levels)].sort().join(',');
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState({ key: '', status: 'idle', prices: {}, error: '' });
  useEffect(() => {
    if (!key) { setState({ key, status: 'ready', prices: {}, error: '' }); return undefined; }
    let alive = true;
    setState((s) => ({ ...s, key, status: 'loading', error: '' }));
    const quote = (level, heatmap) => apiCall(`/public/pricing/player-stats-quote?${new URLSearchParams({ level, heatmap: String(heatmap) })}`);
    const totalOf = (d) => Number(d.total ?? (Number(d.base_cost) || 0) + (Number(d.heatmap_cost) || 0)) || 0;
    const t = setTimeout(() => {
      Promise.all(key.split(',').map((level) => Promise.all([quote(level, false), quote(level, true)]).then(([b, hm]) => [level, { base: totalOf(b), heat: totalOf(hm) }])))
        .then((rows) => alive && setState({ key, status: 'ready', prices: Object.fromEntries(rows), error: '' }))
        .catch((e) => alive && setState({ key, status: 'error', prices: {}, error: e?.message || 'Could not load token cost' }));
    }, 150);
    return () => { alive = false; clearTimeout(t); };
  }, [key, nonce]);
  const fresh = state.key === key;
  return { prices: fresh ? state.prices : {}, error: fresh ? state.error : '', ready: fresh && state.status === 'ready', retry: () => setNonce((n) => n + 1) };
}
/** Finds the registered home ground of a club: club record → its ground name → the matching venue record. */
export function useHomeVenue({ name, id }) {
  const key = `${id || ''}|${lc(name)}`;
  const [res, setRes] = useState({ key: '', status: 'idle', venue: null });
  useEffect(() => {
    if (!id || !name) { setRes({ key, status: 'idle', venue: null }); return undefined; }
    let alive = true;
    setRes({ key, status: 'loading', venue: null });
    const t = setTimeout(async () => {
      try {
        const clubRows = (await fetchDirRows('club', name)).map(normalizeDirRow('club'));
        const club = clubRows.find((r) => String(r.id) === String(id)) || clubRows.find((r) => dirNorm(r.name) === dirNorm(name));
        if (!alive) return;
        const raw = club?.raw || {};
        const ground = String(club?.ground || raw.home_ground || raw.stadium_name || '').trim();
        const venueId = String(raw.home_venue_id || raw.home_ground_id || raw.venue_id || '');
        if (!club || !ground) { setRes({ key, status: 'none', venue: null }); return; }
        let venue = null;
        try {
          const rows = searchRows(await fetchDirRows('venue', ground), 'venue', ground);
          const ng = dirNorm(ground);
          venue = rows.find((v) => venueId && String(v.id) === venueId) || rows.find((v) => dirNorm(v.name) === ng) || rows.find((v) => dirNorm(v.name).startsWith(ng)) || null;
        } catch (e) { /* fall back to the club's own location below */ }
        if (!venue) {
          venue = { kind: 'venue', id: '', name: ground, address: club.address, type: '', capacity: null, lat: null, lng: null, registered: false,
            country: club.country, country_code: club.country_code, state: club.state, region: club.region, province: club.province, county: club.county,
            lga: club.lga, subregion: club.subregion, city: club.city, region_label: club.region_label, subregion_label: club.subregion_label };
        }
        if (alive) setRes({ key, status: 'found', venue });
      } catch (e) { if (alive) setRes({ key, status: 'error', venue: null }); }
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [key]);
  return res.key === key ? res : { key, status: id && name ? 'loading' : 'idle', venue: null };
}

export function useDismissals(uid) {
  const key = `${DISMISS_KEY}:${uid || 'anon'}`;
  const read = () => { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { return {}; } };
  const [dismissed, setDismissed] = useState(read);
  useEffect(() => { setDismissed(read()); }, [key]);
  const dismiss = (matchId, ko) => setDismissed((d) => {
    const next = { ...d, [String(matchId)]: Number.isFinite(ko) ? ko : Date.now() };
    const cutoff = Date.now() - 2 * 864e5; /* records for matches finished 2+ days ago are no longer needed */
    Object.keys(next).forEach((k) => { if (typeof next[k] === 'number' && next[k] < cutoff) delete next[k]; });
    try { localStorage.setItem(key, JSON.stringify(next)); } catch (e) { /* storage unavailable */ }
    return next;
  });
  return [dismissed, dismiss];
}
