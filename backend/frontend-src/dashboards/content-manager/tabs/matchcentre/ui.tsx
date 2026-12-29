// @ts-nocheck — the same Match Centre form controls as the player and club dashboards.
/** Match Centre — UI primitives: badges, token confirmation, form fields and the club/venue directory inputs. */
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import {
  lc, clsx, uniq, plural, statusBadgeClass, dirNorm, dirLocation, searchRows, fetchDirRows,
  venuePatchFromRow, VENUE_BLANK, VENUE_FIELDS_BLANK, tzPatch,
} from './logic';
import { useGeo } from './hooks';
import ModalDrawer from '../../components/ModalDrawer';

/* ═══════════════════════════════════════════════════════════
   GENERIC UI
═══════════════════════════════════════════════════════════ */
export const Badge = ({ status, children }) => <span class={statusBadgeClass(status)}>{children}</span>;

/** Token debit confirmation: who pays what, before anything is charged. */
export function TokenConfirmModal({ data, onCancel }) {
  return <ModalDrawer title={<><i class="fas fa-coins" aria-hidden="true"></i> Confirm token usage</>} onClose={onCancel} width={520} labelId="cm-token-confirm-title">
      <div class="token-box">
        <div class="token-box-title"><i class="fas fa-receipt" aria-hidden="true"></i> {data.title}</div>
        {data.details ? <div style="font-size:.8rem;margin-bottom:.45rem;">{data.details}</div> : null}
        {(data.lines || []).map(([label, value], i) => <div key={`${label}-${i}`} class="token-line cm-token-line"><span>{label}</span><span>{value}</span></div>)}
        <div class="token-line"><span>{data.totalLabel || 'Total token cost'}</span><span>{plural(data.cost, 'token')}</span></div>
      </div>
      <p class="confirm-dialog__message">{data.footer}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-outline" onClick={onCancel}>Cancel</button>
        <button type="button" class="btn btn-primary" data-autofocus onClick={data.onConfirm}><i class="fas fa-check" aria-hidden="true"></i> Confirm &amp; Submit</button>
      </div>
    </ModalDrawer>;
}

export function KvGrid({ items }) {
  return <div class="kv-grid">{items.map(([label, value, mono], i) => <div key={`${label}-${i}`}><span class="kv-k">{label}</span><span class={clsx('kv-v', mono && 'mono')}>{value || '—'}</span></div>)}</div>;
}

/* ── form fields ── */
export const Field = ({ label, required, hint, children }) => <div class="fg"><label class="fl">{label}{required ? ' *' : ''}</label>{children}{hint ? <div class="fhint">{hint}</div> : null}</div>;
export const Input = ({ onChange, ...rest }) => <input class="fc" onInput={(e) => onChange(e.target.value)} {...rest} />;
export const Textarea = ({ onChange, ...rest }) => <textarea class="fc" onInput={(e) => onChange(e.target.value)} {...rest}></textarea>;
export const ReadOnlyField = ({ label, value, empty = 'Not provided yet' }) => <div class="fg"><label class="fl"><i class="fas fa-lock" style="font-size:.65rem;"></i> {label}</label><div class="fc ro">{value || empty}</div></div>;
/** Dropdown that always contains the current value, even when it is not part of the fetched option list. */
export function Select({ value, onChange, options, placeholder, ...rest }) {
  const opts = (options || []).map((o) => (Array.isArray(o) ? o : [o, o]));
  const current = value == null ? '' : value;
  const all = current !== '' && !opts.some(([v]) => String(v) === String(current)) ? [...opts, [current, current]] : opts;
  return <select key={all.length} class="fc" value={current} onChange={(e) => onChange(e.target.value)} {...rest}>
      {placeholder != null ? <option value="">{placeholder}</option> : null}
      {all.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>;
}
export const Section = ({ icon, title, children }) => <div class="form-sec"><div class="form-sec-title"><i class={`fas ${icon}`}></i> {title}</div>{children}</div>;

/* ═══════════════════════════════════════════════════════════
   DIRECTORY SEARCH INPUT (venues & clubs) — live, filtered; selecting a record locks it
═══════════════════════════════════════════════════════════ */
export function DirectoryInput({ kind, label, hint, placeholder, value, locked, required, excludeId, onText, onPick, onClear, children }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const box = useRef(null);
  const q = String(value || '').trim();
  const noun = kind === 'venue' ? 'venues' : 'clubs';

  useEffect(() => {
    const onDoc = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc, { passive: true });
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('touchstart', onDoc); };
  }, []);

  useEffect(() => {
    if (locked || !open) return undefined;
    if (!q) { setRows([]); setError(''); setLoading(false); setActive(-1); return undefined; }
    const my = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const list = await fetchDirRows(kind, q);
        if (my !== seq.current) return;
        setRows(searchRows(list, kind, q, excludeId)); setError(''); setActive(-1);
      } catch (e) {
        if (my !== seq.current) return;
        setRows([]); setError('Directory suggestions are temporarily unavailable. You can continue entering the details manually.');
      } finally { if (my === seq.current) setLoading(false); }
    }, 220);
    return () => { clearTimeout(t); seq.current += 1; };
  }, [q, open, locked, kind, excludeId]);

  const pick = (row) => { setOpen(false); setRows([]); onPick(row); };
  const onKeyDown = (e) => {
    if (locked) return;
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!open || !rows.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(rows[active]); }
  };

  return <div class="fg" ref={box}>
      <label class="fl">{locked ? <i class="fas fa-lock" style="font-size:.65rem;"></i> : null}{label}{required ? ' *' : ''}</label>
      <div class="dir-wrap">
        <div class="dir-row">
          <input class="fc" type="text" autocomplete="off" value={value || ''} readOnly={!!locked} required={!!required} placeholder={placeholder}
            onInput={(e) => { if (locked) return; onText(e.target.value); setOpen(true); }}
            onFocus={() => { if (!locked) setOpen(true); }} onKeyDown={onKeyDown} />
          {locked ? <button type="button" class="btn btn-outline btn-sm" onClick={onClear}><i class="fas fa-pen"></i> Change</button> : null}
        </div>
        {open && !locked && q ? <div class="venue-suggestions" role="listbox">
            {loading ? <div class="venue-option"><small><i class="fas fa-spinner fa-spin"></i> Searching {noun}…</small></div> : null}
            {!loading && error ? <div class="venue-option"><small>{error}</small></div> : null}
            {!loading && !error && rows.length === 0 ? <div class="venue-option"><small>No registered {noun} contain “{q}”. Keep typing to enter a {kind === 'venue' ? 'ground' : 'team'} name manually.</small></div> : null}
            {rows.map((r, i) => <div key={`${r.id}-${i}`} role="option" class={clsx('venue-option', i === active && 'active')} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                <b>{r.name}</b>
                <small>{dirLocation(r) || 'Location not provided'}</small>
                <small>{kind === 'venue' ? uniq([r.type || 'Venue type not specified', r.address]).join(' · ') : uniq([r.category, r.ground]).join(' · ')}</small>
              </div>)}
          </div> : null}
      </div>
      {hint ? <div class="fhint">{hint}</div> : null}
      {children}
    </div>;
}

export function ClubInput({ label, value, card, excludeId, onText, onPick, onClear }) {
  return <DirectoryInput kind="club" label={label} required locked={!!card} excludeId={excludeId}
      hint="Search a registered club or type a team name" placeholder="Start typing club name..."
      value={value} onText={onText} onPick={onPick} onClear={onClear}>
      {card ? <div class="dir-card">
          <strong><i class="fas fa-shield-halved"></i> {card.name}</strong>
          <div>{uniq([card.category, card.ground]).join(' · ') || 'Registered club'}</div>
          <div>{dirLocation(card) || 'Location not provided'}</div>
        </div> : null}
    </DirectoryInput>;
}

/** Venue search plus the full location block (country → region → subregion → city → address → type → capacity).
    A registered venue fills and locks every field; otherwise they are editable. */
export function VenueSection({ form, set, countries, hv, usingHome, homeDiffers }) {
  const locked = !!form.venue_locked;
  const region = form.venue_region || form.venue_state || form.venue_province || form.venue_county || '';
  const sub = form.venue_subregion || form.venue_lga || '';
  const geo = useGeo(form.venue_country_code, region);
  const regionLabel = locked ? (form.venue_region_label || geo.regionLabel) : geo.regionLabel;
  const subregionLabel = locked ? (form.venue_subregion_label || geo.subregionLabel) : geo.subregionLabel;

  useEffect(() => {
    if (!locked && (form.venue_region_label !== geo.regionLabel || form.venue_subregion_label !== geo.subregionLabel)) {
      set({ venue_region_label: geo.regionLabel, venue_subregion_label: geo.subregionLabel });
    }
  }, [geo.regionLabel, geo.subregionLabel, locked]);

  /* Keep country name and code in step when only one is known (e.g. a prefill). */
  useEffect(() => {
    if (!countries.length) return;
    if (!form.venue_country_code && form.venue_country) {
      const c = countries.find((x) => dirNorm(x.name) === dirNorm(form.venue_country));
      if (c) set({ venue_country_code: c.code });
    } else if (form.venue_country_code && !form.venue_country) {
      const c = countries.find((x) => x.code === String(form.venue_country_code).toUpperCase());
      if (c) set({ venue_country: c.name });
    }
  }, [countries, form.venue_country, form.venue_country_code]);

  const countryOptions = useMemo(() => countries.map((c) => [c.code, c.name]), [countries]);
  const onCountry = (code) => {
    const c = countries.find((x) => x.code === code.toUpperCase());
    set({ ...VENUE_FIELDS_BLANK, venue_country_code: code, venue_country: c?.name || code, ...tzPatch(code), venue_mode: 'custom', venue_source_key: '' });
  };
  const onRegion = (v) => {
    const label = lc(geo.regionLabel);
    set({ venue_region: v, venue_state: v, venue_province: /province/.test(label) ? v : '', venue_county: /county/.test(label) ? v : '', venue_lga: '', venue_subregion: '', venue_detailed_address: '', venue_id: '' });
  };
  const onSub = (v) => {
    const label = lc(geo.subregionLabel);
    set({ venue_subregion: v, venue_lga: /lga|local government/.test(label) ? v : '', venue_county: /county/.test(label) ? v : form.venue_county, venue_id: '' });
  };
  const capText = form.venue_capacity ? Number(form.venue_capacity).toLocaleString() : '';
  const ro = (label, value, empty = 'Not registered') => <ReadOnlyField label={label} value={value} empty={empty} />;

  return <div class="mc-grid">
      <div class="mc-span-2">
        <DirectoryInput kind="venue" label="Venue / Stadium" required locked={locked} placeholder="Search registered venue"
          value={form.venue_address || form.venue_name || ''}
          onText={(v) => set({ venue_address: v, venue_name: v, venue_id: '', venue_mode: 'custom', venue_source_key: '' })}
          onPick={(r) => set({ ...venuePatchFromRow(r, countries), venue_mode: 'custom', venue_source_key: '' })}
          onClear={() => set({ ...VENUE_BLANK, venue_mode: 'custom', venue_source_key: '' })}>
          {locked ? <div class="fhint"><i class="fas fa-location-dot"></i> Registered venue{usingHome ? <span class="chip chip-green"><i class="fas fa-house-flag"></i> Home venue</span> : null}{form.venue_type ? ` · ${form.venue_type}` : ''}{capText ? ` · Capacity ${capText}` : ''}</div> : null}
        </DirectoryInput>
      </div>
      {locked
        ? ro('Country', form.venue_country)
        : <Field label="Country" required><Select value={form.venue_country_code} onChange={onCountry} options={countryOptions} placeholder="Select country" required /></Field>}

      {hv.status === 'loading' ? <div class="note note-blue mc-span-3"><i class="fas fa-spinner fa-spin"></i> Looking up {form.home_team ? <><strong>{form.home_team}</strong>’s</> : 'the home team’s'} home ground…</div> : null}
      {usingHome && hv.status === 'found' ? <div class="note note-green mc-span-3"><i class="fas fa-house-flag"></i> Default venue: the home ground of <strong>{form.home_team}</strong> was filled in for you. Playing somewhere else?
          <button type="button" class="btn btn-outline btn-sm" style="margin-left:.4rem;" onClick={() => set({ ...VENUE_BLANK, venue_mode: 'custom', venue_source_key: '' })}><i class="fas fa-magnifying-glass"></i> Search another venue</button></div> : null}
      {homeDiffers ? <div class="note note-blue mc-span-3"><i class="fas fa-house-flag"></i> <strong>{form.home_team}</strong>’s registered home ground is <strong>{hv.venue.name}</strong>.
          <button type="button" class="btn btn-outline btn-sm" style="margin-left:.4rem;" onClick={() => set({ venue_mode: 'auto', venue_source_key: '' })}><i class="fas fa-rotate-left"></i> Use home venue</button></div> : null}
      {form.home_club_id && ['none', 'error'].includes(hv.status) && form.venue_mode !== 'custom' && !form.venue_address ? <div class="note note-amber mc-span-3"><i class="fas fa-circle-info"></i> No home ground is registered for <strong>{form.home_team}</strong>. Search for the venue or type the ground name.</div> : null}

      {locked ? ro(regionLabel, region)
        : <Field label={geo.regionLabel} required><Select value={region} options={geo.regions} required placeholder={`Select ${geo.regionLabel.toLowerCase()}…`} onChange={onRegion} /></Field>}
      {locked ? ro(subregionLabel, sub)
        : <Field label={geo.subregionLabel} required={geo.subregions.length > 0}>
            {geo.subregions.length
              ? <Select value={sub} options={geo.subregions} required placeholder={`Select ${geo.subregionLabel.toLowerCase()}…`} onChange={onSub} />
              : <Input value={sub} placeholder={geo.subregionLabel} onChange={(v) => set({ venue_subregion: v, venue_lga: v })} />}
          </Field>}
      {locked ? ro('City / district', form.venue_city)
        : <Field label="City / district (optional)"><Input value={form.venue_city} placeholder="City or district" onChange={(v) => set({ venue_city: v })} /></Field>}

      <div class="mc-span-3">
        {locked ? ro('Street / detailed venue address', form.venue_detailed_address, 'No detailed address registered')
          : <Field label="Street / detailed venue address" hint="Fills in automatically when you pick a registered venue.">
              <Input value={form.venue_detailed_address || ''} placeholder="House number, street, area, town…" onChange={(v) => set({ venue_detailed_address: v })} /></Field>}
      </div>
      {locked ? ro('Venue / pitch type', form.venue_type)
        : <Field label="Venue / pitch type"><Input value={form.venue_type || ''} placeholder="e.g. Stadium, Training Ground" onChange={(v) => set({ venue_type: v })} /></Field>}
      {locked ? ro('Venue capacity', capText)
        : <Field label="Venue capacity"><Input type="number" min="0" value={form.venue_capacity ?? ''} placeholder="Registered capacity" onChange={(v) => set({ venue_capacity: v === '' ? null : Number(v) })} /></Field>}
    </div>;
}
