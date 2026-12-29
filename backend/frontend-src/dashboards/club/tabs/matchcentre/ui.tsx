// @ts-nocheck — ported from the original EnejiStats club Match Centre; logic preserved line for line.
/** Club Match Centre UI kit — tabs, dialogs, token boxes, form fields, registered venue / club search and location fields. */
import { useState, useEffect, useMemo, useRef } from 'preact/hooks';
import ModalDrawer from '../../components/ModalDrawer';
import {
  DEFAULT_REGION_LABEL, DEFAULT_SUBREGION_LABEL, Dir, PHONE_PATTERN, asList, cap, clsx, dirLocation, dirNorm, searchRows, statusBadgeClass, uniq, useGeo,
} from './logic';

/* ═══════════════════════════════════════════════════════════
   GENERIC UI COMPONENTS
═══════════════════════════════════════════════════════════ */
export function EmptyState({ icon, text, sub }) {
  return (<div class="empty-state"><i class={`fas ${icon}`}></i><div>{text}</div>{sub ? (<small>{sub}</small>) : null}</div>);
}

export function Splash({ icon, color, title, text, onRetry }) {
  return (<div class="splash">
      <i class={`fas ${icon}`} style={{ fontSize: '2.5rem', color }}></i>
      <div style="font-weight:700;">{title}</div>
      {text ? (<div style="font-size:0.85rem;color:var(--text-light);">{text}</div>) : null}
      {onRetry ? (<button class="btn btn-primary" onClick={onRetry}>Retry</button>) : null}
    </div>);
}

export function Tabs({ tabs, active, onChange }) {
  return (<div class="tabs">
      {tabs.map(([key, label, icon]) => (<button type="button" key={key} class={clsx('tab-btn', active === key && 'active')} onClick={(e) => { e.stopPropagation(); onChange(key); }}>
          {icon ? (<><i class={`fas ${icon}`} aria-hidden="true"></i>{' '}</>) : null}{label}
        </button>))}
    </div>);
}

export function FilterBar({ options, value, onChange }) {
  return (<div class="filter-bar">
      {options.map((o) => {
        const [key, label] = Array.isArray(o) ? o : [o, cap(o)];
        return (<button type="button" key={key} class={clsx('filter-btn', value === key && 'active')} aria-pressed={value === key} onClick={() => onChange(key)}>{label}</button>);
      })}
    </div>);
}

export function Pagination({ page, pages, hasNext, onChange }) {
  const last = pages != null ? page >= pages : !hasNext;
  return (<div class="pagination">
      <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>Prev</button>
      <span>Page {page}{pages != null ? ` of ${pages}` : ''}</span>
      <button type="button" disabled={last} onClick={() => onChange(page + 1)}>Next</button>
    </div>);
}

export function Modal({ title, icon, maxWidth = 460, onClose, children }) {
  /* The dashboard's accessible dialog: Escape closes, focus stays inside and returns to the opener. */
  return (
    <ModalDrawer title={<><i class={`fas ${icon}`} aria-hidden="true"></i> {title}</>} onClose={onClose} width={maxWidth} labelId="cd-mc-modal-title">
      {children}
    </ModalDrawer>
  );
}

export function Badge({ status, children }) {
  return (<span class={statusBadgeClass(status)}>{children}</span>);
}

export function KvGrid({ items }) {
  return (<div class="kv-grid">
      {items.map(([label, value, opts = {}], i) => (<div key={`${label}-${i}`}>
          <span class="kv-k">{label}</span>
          <span class={clsx('kv-v', opts.mono && 'mono')} style={opts.color ? { color: opts.color } : null}>{value || '—'}</span>
        </div>))}
    </div>);
}

export function TokenBox({ title, detail, lines, totalLabel, total, footer }) {
  return (<div class="token-box">
      <div class="token-box-title"><i class="fas fa-receipt"></i> {title}</div>
      {detail ? (<div style="font-size:0.8rem;margin-bottom:0.45rem;">{detail}</div>) : null}
      {lines.filter(Boolean).map(([label, value]) => (<div key={label} class="token-line"><span>{label}</span><strong>{value}</strong></div>))}
      <div class="token-line total"><span>{totalLabel}</span><span>{total}</span></div>
      {footer ? (<div class="token-foot"><i class="fas fa-info-circle"></i> {footer}</div>) : null}
    </div>);
}

export function TokenConfirmModal({ data, onCancel }) {
  return (<Modal title="Confirm token usage" icon="fa-coins" onClose={onCancel}>
      <TokenBox title={data.title} detail={data.details} lines={[]} totalLabel="Total token cost" total={`${data.cost} tokens`} />
      <div style="font-size:0.8rem;color:var(--text-light);margin-bottom:0.8rem;">
        Available after this request: <strong>{data.available - data.cost}</strong> tokens
      </div>
      <div class="row">
        <button type="button" class="btn btn-primary" style="flex:1;" onClick={data.onConfirm}><i class="fas fa-check"></i> Confirm & Continue</button>
        <button type="button" class="btn btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </Modal>);
}

/* ── Form field components ── */
export function Field({ label, required, hint, children }) {
  return (<div class="fg">
      <label class="fl">{label}{required ? ' *' : ''}</label>
      {children}
      {hint ? (<div class="fhint">{hint}</div>) : null}
    </div>);
}

export function Input({ onChange, ...rest }) {
  return (<input class="fc" onInput={(e) => onChange(e.target.value)} {...rest} />);
}

export function Textarea({ onChange, ...rest }) {
  return (<textarea class="fc" onInput={(e) => onChange(e.target.value)} {...rest}></textarea>);
}

/** Dropdown that always contains the current value, even when it is not part of the fetched option list. */
export function Select({ value, onChange, options, placeholder, ...rest }) {
  const opts = (options || []).map((o) => (Array.isArray(o) ? o : [o, o]));
  const current = value == null ? '' : value;
  const all = current !== '' && !opts.some(([v]) => String(v) === String(current)) ? [...opts, [current, current]] : opts;
  return (<select key={all.length} class="fc" value={current} onChange={(e) => onChange(e.target.value)} {...rest}>
      {placeholder != null ? (<option value="">{placeholder}</option>) : null}
      {all.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
    </select>);
}

export const ReadOnlyField = ({ label, value, hint, empty = 'Not provided yet' }) => (<div class="fg"><label class="fl"><i class="fas fa-lock" style="font-size:0.65rem;"></i> {label}</label><div class="fc ro">{value || empty}</div>{hint ? (<div class="fhint">{hint}</div>) : null}</div>);

/* ═══════════════════════════════════════════════════════════
   DIRECTORY SEARCH INPUT (venues & clubs)
   Live search, filtered so only records containing the typed text appear. Selecting a record locks it.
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
        const data = await (kind === 'venue' ? Dir.venues(q) : Dir.clubs(q));
        if (my !== seq.current) return;
        const list = kind === 'venue' ? asList(data, 'venues') : asList(data, 'clubs');
        setRows(searchRows(list.length ? list : asList(data, 'results'), kind, q, excludeId));
        setError('');
        setActive(-1);
      } catch (e) {
        if (my !== seq.current) return;
        setRows([]);
        setError('Directory suggestions are temporarily unavailable. You can continue entering the details manually.');
      } finally {
        if (my === seq.current) setLoading(false);
      }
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

  const showList = open && !locked && !!q;
  return (<div class="fg" ref={box}>
      <label class="fl">{locked ? (<><i class="fas fa-lock" style="font-size:0.65rem;" aria-hidden="true"></i>{' '}</>) : null}{label}{required ? ' *' : ''}</label>
      <div class="dir-wrap">
        <div class="dir-row">
          <input class="fc" type="text" autocomplete="off" value={value || ''} readOnly={!!locked} required={!!required} placeholder={placeholder}
            onInput={(e) => { if (locked) return; onText(e.target.value); setOpen(true); }}
            onFocus={() => { if (!locked) setOpen(true); }}
            onKeyDown={onKeyDown} />
          {locked ? (<button type="button" class="btn btn-outline btn-sm" onClick={onClear}><i class="fas fa-pen"></i> Change</button>) : null}
        </div>
        {showList ? (<div class="venue-suggestions" role="listbox">
            {loading ? (<div class="venue-option"><small><i class="fas fa-spinner fa-spin"></i> Searching {noun}…</small></div>) : null}
            {!loading && error ? (<div class="venue-option"><small>{error}</small></div>) : null}
            {!loading && !error && rows.length === 0 ? (<div class="venue-option"><small>No registered {noun} contain “{q}”. Keep typing to enter a {kind === 'venue' ? 'ground' : 'team'} name manually.</small></div>) : null}
            {rows.map((r, i) => (<div key={`${r.id}-${i}`} role="option" class={clsx('venue-option', i === active && 'active')}
                onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
                <b>{r.name}</b>
                <small>{dirLocation(r) || 'Location not provided'}</small>
                <small>{kind === 'venue' ? uniq([r.type || 'Venue type not specified', r.address]).join(' · ') : uniq([r.category, r.ground]).join(' · ')}</small>
              </div>))}
          </div>) : null}
      </div>
      {hint ? (<div class="fhint">{hint}</div>) : null}
      {children}
    </div>);
}

/** Strips UI-only keys so they never reach the API payload. */
export const stripLocal = (form) => { const { venue_locked, ...clean } = form; return clean; };

export const VENUE_RESET = {
  venue_locked: false, venue_id: '', venue_name: '', venue_address: '', venue_detailed_address: '',
  venue_country: '', venue_country_code: '', venue_state: '', venue_region: '', venue_province: '', venue_county: '',
  venue_lga: '', venue_subregion: '', venue_city: '', venue_type: '', venue_capacity: null, venue_gps_lat: null, venue_gps_lng: null,
  venue_region_label: DEFAULT_REGION_LABEL, venue_subregion_label: DEFAULT_SUBREGION_LABEL,
};

/** Venue field. A selected registered venue fills and locks every location field so only registered data shows. */
export function VenueInput({ form, set, countries, note }) {
  const locked = !!form.venue_locked;
  const pick = (r) => {
    const code = r.country_code || (countries.find((c) => dirNorm(c.name) === dirNorm(r.country)) || {}).code || '';
    const region = r.region || r.state || r.province || r.county;
    set({
      venue_locked: true, venue_id: r.id, venue_name: r.name, venue_address: r.name, venue_detailed_address: r.address,
      venue_country: r.country, venue_country_code: String(code || '').toUpperCase(),
      venue_state: r.state || region, venue_region: region, venue_province: r.province, venue_county: r.county,
      venue_lga: r.lga, venue_subregion: r.subregion || r.lga, venue_city: r.city,
      venue_type: r.type, venue_capacity: r.capacity, venue_gps_lat: r.lat, venue_gps_lng: r.lng,
      venue_region_label: r.region_label || DEFAULT_REGION_LABEL, venue_subregion_label: r.subregion_label || DEFAULT_SUBREGION_LABEL,
    });
  };
  return (<DirectoryInput kind="venue" label="Venue / Stadium Name" required locked={locked}
      hint="Search a registered stadium or type a ground name" placeholder="Start typing stadium or ground name..."
      value={(locked ? form.venue_name || form.venue_address : form.venue_address || form.venue_name) || ''}
      onText={(v) => set({ venue_address: v, venue_name: v, venue_id: '' })}
      onPick={pick} onClear={() => set(VENUE_RESET)}>
      {locked ? (<div class="dir-card">
          <strong><i class="fas fa-location-dot"></i> {form.venue_name || form.venue_address}</strong>
          <div>{uniq([form.venue_city, form.venue_lga, form.venue_subregion, form.venue_state, form.venue_region, form.venue_province, form.venue_county, form.venue_country]).join(' · ') || 'Location not provided'}</div>
          <div>{form.venue_type || 'Venue type not specified'}{form.venue_capacity ? ` · Capacity ${Number(form.venue_capacity).toLocaleString()}` : ''}</div>
          <div>{form.venue_detailed_address || 'No detailed address registered'}</div>
        </div>) : null}
      {note ? (<div class="note note-green" style="margin-bottom:0.6rem;"><i class="fas fa-wand-magic-sparkles"></i> {note}</div>) : null}
    </DirectoryInput>);
}

/** Opponent club field with the same live, filtered directory search. */
export function ClubInput({ label, value, card, excludeId, onText, onPick, onClear }) {
  return (<DirectoryInput kind="club" label={label} required locked={!!card} excludeId={excludeId}
      hint="Search a registered club or type a team name" placeholder="Start typing club name..."
      value={value} onText={onText} onPick={onPick} onClear={onClear}>
      {card ? (<div class="dir-card">
          <strong><i class="fas fa-shield-halved"></i> {card.name}</strong>
          <div>{uniq([card.category, card.ground]).join(' · ') || 'Registered club'}</div>
          <div>{dirLocation(card) || 'Location not provided'}</div>
        </div>) : null}
    </DirectoryInput>);
}

/** Country → Region → Subregion → City fields bound to venue_* form keys. Read-only while a registered venue is loaded. */
export function LocationFields({ form, set, countries, fixed = {} }) {
  const locked = !!form.venue_locked;
  const regionValue = form.venue_region || form.venue_state || form.venue_province || form.venue_county || '';
  const subValue = form.venue_subregion || form.venue_lga || '';
  // A registered venue shows its own saved location, so no area list is needed while it is locked.
  const geo = useGeo(form.venue_country_code, locked ? '' : regionValue);
  const regionLabel = locked ? (form.venue_region_label || geo.regionLabel) : geo.regionLabel;
  const subregionLabel = locked ? (form.venue_subregion_label || geo.subregionLabel) : geo.subregionLabel;

  useEffect(() => {
    if (locked) return;
    if (form.venue_region_label !== geo.regionLabel || form.venue_subregion_label !== geo.subregionLabel) {
      set({ venue_region_label: geo.regionLabel, venue_subregion_label: geo.subregionLabel });
    }
  }, [geo.regionLabel, geo.subregionLabel, locked]);

  // Keep country name and code in step when only one of them is known (e.g. a counter-proposal prefill)
  useEffect(() => {
    if (!countries.length) return;
    if (!form.venue_country_code && form.venue_country) {
      const c = countries.find((x) => dirNorm(x.name) === dirNorm(form.venue_country));
      if (c) set({ venue_country_code: String(c.code).toUpperCase() });
    } else if (form.venue_country_code && !form.venue_country) {
      const c = countries.find((x) => String(x.code).toUpperCase() === String(form.venue_country_code).toUpperCase());
      if (c) set({ venue_country: c.name });
    }
  }, [countries, form.venue_country, form.venue_country_code]);

  const countryOptions = useMemo(() => countries.map((c) => [String(c.code).toUpperCase(), c.name]), [countries]);

  const onCountry = (code) => {
    const c = countries.find((x) => String(x.code || '').toUpperCase() === code.toUpperCase());
    set({ venue_country_code: code, venue_country: c?.name || code, venue_state: '', venue_region: '', venue_province: '', venue_county: '', venue_lga: '', venue_subregion: '', venue_city: '', venue_address: '', venue_name: '', venue_detailed_address: '', venue_id: '' });
  };

  if (locked) {
    return (<>            <ReadOnlyField label="Country" value={form.venue_country} empty="Not registered" />
      <div class="g2">
        <ReadOnlyField label={regionLabel} value={regionValue} empty="Not registered" />
        <ReadOnlyField label={subregionLabel} value={subValue} empty="Not registered" />
      </div>
      <ReadOnlyField label="City / District (optional)" value={form.venue_city} empty="Not registered" />
      <ReadOnlyField label="Street / Detailed Venue Address" value={form.venue_detailed_address} empty="No detailed address registered" />
      <div class="g2">
        <ReadOnlyField label="Venue / Pitch Type" value={form.venue_type} empty="Not registered" />
        <ReadOnlyField label="Venue Capacity" value={form.venue_capacity ? Number(form.venue_capacity).toLocaleString() : ''} empty="Not registered" />
      </div></>);
  }

  return (<>          {fixed.venue_country ? (<ReadOnlyField label="Country" value={form.venue_country} />) : (<Field label="Country" required>
      <Select value={form.venue_country_code} onChange={onCountry} options={countryOptions} placeholder="Select country" required />
    </Field>)}
    <div class="g2">
      {fixed.venue_region || fixed.venue_state ? (<ReadOnlyField label={geo.regionLabel} value={regionValue} />) : (<Field label={geo.regionLabel} required>
        <Select value={regionValue} options={geo.regions} required
          placeholder={`Select ${geo.regionLabel.toLowerCase()}…`}
          onChange={(v) => {
            const label = String(geo.regionLabel || '').toLowerCase();
            set({ venue_region: v, venue_state: v, venue_province: /province/.test(label) ? v : '', venue_county: /county/.test(label) ? v : '', venue_lga: '', venue_subregion: '', venue_detailed_address: '', venue_id: '' });
          }} />
      </Field>)}
      {fixed.venue_lga ? (<ReadOnlyField label={geo.subregionLabel} value={subValue} />) : (<Field label={geo.subregionLabel} required={geo.subregions.length > 0}>
        {geo.subregions.length
          ? (<Select value={subValue} options={geo.subregions} required
              placeholder={`Select ${geo.subregionLabel.toLowerCase()}…`} onChange={(v) => {
                const label = String(geo.subregionLabel || '').toLowerCase();
                set({ venue_subregion: v, venue_lga: /lga|local government/.test(label) ? v : '', venue_county: /county/.test(label) ? v : form.venue_county, venue_id: '' });
              }} />)
          : (<Input value={subValue} placeholder={geo.subregionLabel} onChange={(v) => set({ venue_subregion: v, venue_lga: v })} />)}
      </Field>)}
    </div>
    {fixed.venue_city ? (<ReadOnlyField label="City / District" value={form.venue_city} />) : (<Field label="City / District (optional)">
      <Input value={form.venue_city} placeholder="City or district" onChange={(v) => set({ venue_city: v })} />
    </Field>)}
    {fixed.venue_detailed_address ? (<ReadOnlyField label="Street / Detailed Venue Address" value={form.venue_detailed_address} />) : (<Field label="Street / Detailed Venue Address">
      <Textarea value={form.venue_detailed_address || ''} rows="2" placeholder="House number, street, area, town…" onChange={(v) => set({ venue_detailed_address: v })} />
    </Field>)}
    <div class="g2">
      {fixed.venue_type ? (<ReadOnlyField label="Venue / Pitch Type" value={form.venue_type} />) : (<Field label="Venue / Pitch Type">
        <Input value={form.venue_type || ''} placeholder="e.g. Stadium, Training Ground" onChange={(v) => set({ venue_type: v })} />
      </Field>)}
      {fixed.venue_capacity ? (<ReadOnlyField label="Venue Capacity" value={form.venue_capacity} />) : (<Field label="Venue Capacity">
        <Input type="number" value={form.venue_capacity ?? ''} placeholder="Registered capacity" onChange={(v) => set({ venue_capacity: v === '' ? null : Number(v) })} />
      </Field>)}
    </div></>);
}

/** Jersey + phone + tracking type (shared by stats form and match-request modal). */
export function CoverageFields({ form, set, trackingOptions, trackingPlaceholder, fixedJersey, children }) {
  return (<>          <div class="g2">
      {fixedJersey ? (<ReadOnlyField label="Your Jersey Color" value={fixedJersey} />) : (<Field label="Your Jersey Color" required>
        <Input value={form.jersey_color} placeholder="e.g. Blue and White" required onChange={(v) => set({ jersey_color: v })} />
      </Field>)}
      <Field label="Contact Phone" required hint="Nigerian format: 080xxxxxxxx or 2348xxxxxxxxx">
        <Input type="tel" value={form.contact_phone} placeholder="080xxxxxxxx" pattern={PHONE_PATTERN} required onChange={(v) => set({ contact_phone: v })} />
      </Field>
    </div>
    <Field label="Stats Tracking Type" required>
      <Select value={form.tracking_type} options={trackingOptions} placeholder={trackingPlaceholder} required onChange={(v) => set({ tracking_type: v })} />
      {children}
    </Field></>);
}

/** One club's own stats request: what to track and, when players are included, how many. */
export function StatsChoiceFields({ config, kind, count, onChange, label = 'Your Stats Request', hint }) {
  const option = config.options.find((o) => o.value === kind);
  const needsPlayers = !!option?.needs_players;
  return (<>
    <Field label={label} required hint={hint}>
      <Select value={kind} options={config.options.map((o) => [o.value, o.label])} placeholder="Select your stats request" required
        onChange={(v) => onChange({ tracking_type: v, player_count: (config.options.find((o) => o.value === v) || {}).needs_players ? count : '' })} />
      {option ? (<div class="note note-green" style="margin-top:0.4rem;"><i class="fas fa-circle-info"></i> {option.description}</div>) : null}
    </Field>
    {needsPlayers ? (<Field label="Players to Track" required hint={`Between ${config.min_players} and ${config.max_players}. You name the players when you submit your matchday squad.`}>
      <Input type="number" inputMode="numeric" min={config.min_players} max={config.max_players} step="1" value={count} required
        placeholder={`${config.min_players}–${config.max_players}`} onChange={(v) => onChange({ tracking_type: kind, player_count: v })} />
    </Field>) : null}
  </>);
}

/** Token summary for a match-request action, straight from the server's quote. */
export function QuoteBox({ quote, title = 'Token cost' }) {
  if (quote.error) return (<div class="note note-red" style="margin-bottom:0.75rem;" role="alert"><i class="fas fa-exclamation-circle"></i> Could not load the token cost: {quote.error}</div>);
  if (!quote.ready) return (<div class="fhint" style="margin-bottom:0.75rem;" role="status"><i class="fas fa-spinner fa-spin"></i> Working out the token cost…</div>);
  if (!quote.total && !quote.reserved) return (<div class="note note-green" style="margin-bottom:0.75rem;"><i class="fas fa-circle-check"></i> No tokens are needed for this.</div>);
  const lines = quote.lines.map((l) => [l.label, `${l.amount} tokens`]);
  if (quote.reserved) lines.push(['Already reserved for this request', `−${quote.reserved} tokens`]);
  return (<TokenBox title={title} lines={lines}
    totalLabel={quote.released ? 'Returned to your wallet' : 'To reserve now'} total={`${quote.released || quote.due} tokens`}
    footer={<>Balance after: <strong>{quote.balanceAfter}</strong> tokens</>} />);
}
