/** Form building blocks shared by the player, club and venue registration forms. */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { authApi, isAbortError, registrationApi } from '../../api';
import { useLoad } from '../../state/useLoad';
import type { Dict } from '../../types';

export const LEGAL_VERSION = '2.0';
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function Field({ id, label, required, error, hint, children }: { id: string; label: string; required?: boolean; error?: string; hint?: string; children: ComponentChildren }) {
  return (
    <div class={`form-group ${error ? 'has-error' : ''}`}>
      <label for={id}>{label}{required ? <span class="rg-req" aria-hidden="true"> *</span> : null}</label>
      {children}
      {hint && !error ? <div class="rg-hint">{hint}</div> : null}
      {error ? <div class="rg-error" role="alert">{error}</div> : null}
    </div>
  );
}

export interface Place { country: string; country_code: string; state: string; lga: string; }
export const EMPTY_PLACE: Place = { country: 'Nigeria', country_code: 'NG', state: '', lga: '' };

/** Country → state / region → LGA / local area, from the platform's location directory. */
export function PlaceFields({ idPrefix, value, onChange, errors }: { idPrefix: string; value: Place; onChange: (next: Place) => void; errors: Dict }) {
  const countries = useLoad((signal) => registrationApi.countries(signal), []);
  const regions = useLoad((signal) => registrationApi.regions(value.country_code, signal), [value.country_code], !!value.country_code);
  const subregions = useLoad((signal) => registrationApi.subregions(value.country_code, value.state, signal), [value.country_code, value.state], !!value.country_code && !!value.state);
  const list: Dict[] = countries.data?.countries ?? [];
  const regionLabel = regions.data?.region_label || 'State / Region';
  const subLabel = subregions.data?.subregion_label || 'LGA / Local area';
  const regionList = regions.data?.regions ?? [];
  const subList = subregions.data?.subregions ?? [];
  return (
    <div class="form-row rg-row-3">
      <Field id={`${idPrefix}-country`} label="Country" required error={errors.country}>
        <select id={`${idPrefix}-country`} class="dc-select" value={value.country_code} onChange={(event) => {
          const code = event.currentTarget.value;
          onChange({ country_code: code, country: String(list.find((c) => c.code === code)?.name ?? ''), state: '', lga: '' });
        }}>
          {!list.length ? <option value={value.country_code}>{countries.error ? 'Countries could not be loaded' : value.country || 'Loading…'}</option> : null}
          {list.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </Field>
      <Field id={`${idPrefix}-state`} label={regionLabel} required error={errors.state}>
        {regionList.length ? (
          <select id={`${idPrefix}-state`} class="dc-select" value={value.state} onChange={(event) => onChange({ ...value, state: event.currentTarget.value, lga: '' })}>
            <option value="">Select…</option>{regionList.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : <input id={`${idPrefix}-state`} value={value.state} maxLength={80} placeholder={regions.loading ? 'Loading…' : ''} onInput={(event) => onChange({ ...value, state: event.currentTarget.value, lga: '' })} />}
      </Field>
      <Field id={`${idPrefix}-lga`} label={subLabel} required error={errors.lga}>
        {subList.length ? (
          <select id={`${idPrefix}-lga`} class="dc-select" value={value.lga} onChange={(event) => onChange({ ...value, lga: event.currentTarget.value })}>
            <option value="">Select…</option>{subList.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        ) : <input id={`${idPrefix}-lga`} value={value.lga} maxLength={80} disabled={!value.state} placeholder={subregions.loading ? 'Loading…' : ''} onInput={(event) => onChange({ ...value, lga: event.currentTarget.value })} />}
      </Field>
    </div>
  );
}

export interface Gps { lat: number; lng: number; accuracy: number; }
/** Captures the officer's current position. Nothing is typed by hand, so a location cannot be made up. */
export function GpsCapture({ label, value, onChange, error }: { label: string; value: Gps | null; onChange: (gps: Gps | null) => void; error?: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const capture = () => {
    if (!('geolocation' in navigator)) { setState('failed'); return; }
    setState('busy');
    navigator.geolocation.getCurrentPosition(
      (p) => { onChange({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); setState('idle'); },
      () => { onChange(null); setState('failed'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };
  return (
    <div class={`rg-gps ${error ? 'has-error' : ''}`}>
      <div>
        <div class="rg-gps__label">{label}</div>
        <div class="rg-gps__value">{value ? <><i class="fas fa-location-dot" aria-hidden="true"></i> {value.lat.toFixed(6)}, {value.lng.toFixed(6)} <span class="dc-muted">(±{Math.round(value.accuracy)} m)</span></>
          : state === 'failed' ? 'Location could not be read. Allow location access and try again.' : 'Not captured yet'}</div>
        {error ? <div class="rg-error" role="alert">{error}</div> : null}
      </div>
      <button type="button" class="btn btn-sm btn-outline" disabled={state === 'busy'} onClick={capture}><i class={`fas ${state === 'busy' ? 'fa-spinner fa-spin' : 'fa-crosshairs'}`} aria-hidden="true"></i> {value ? 'Capture again' : 'Capture location'}</button>
    </div>
  );
}

/** Email field that checks with the server whether the address is already registered. */
export function EmailField({ id, label, value, onChange, onAvailability, error }: { id: string; label: string; value: string; onChange: (v: string) => void; onAvailability: (ok: boolean | null) => void; error?: string }) {
  const [state, setState] = useState<'idle' | 'checking' | 'free' | 'taken'>('idle');
  const notify = useRef(onAvailability);
  notify.current = onAvailability;
  useEffect(() => {
    const email = value.trim().toLowerCase();
    if (!EMAIL.test(email)) { setState('idle'); notify.current(null); return undefined; }
    const controller = new AbortController();
    setState('checking');
    const timer = window.setTimeout(() => {
      authApi.checkEmail(email, controller.signal)
        .then((result) => { const free = result.available !== false && result.exists !== true; setState(free ? 'free' : 'taken'); notify.current(free); })
        .catch((failure) => { if (!isAbortError(failure)) { setState('idle'); notify.current(null); } });
    }, 450);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [value]);
  return (
    <Field id={id} label={label} required error={error || (state === 'taken' ? 'This email is already registered.' : '')} hint={state === 'checking' ? 'Checking…' : state === 'free' ? 'Available' : undefined}>
      <input id={id} type="email" inputMode="email" autocomplete="off" value={value} maxLength={120} onInput={(event) => onChange(event.currentTarget.value)} />
    </Field>
  );
}

export const passwordProblems = (password: string): string =>
  password.length < 8 ? 'Use at least 8 characters.' : !/[A-Za-z]/.test(password) || !/\d/.test(password) ? 'Use letters and at least one number.' : '';

export function PasswordFields({ idPrefix, password, confirm, onChange, errors }: { idPrefix: string; password: string; confirm: string; onChange: (key: 'password' | 'confirm_password', value: string) => void; errors: Dict }) {
  const [show, setShow] = useState(false);
  return (
    <div class="form-row">
      <Field id={`${idPrefix}-pw`} label="Account password" required error={errors.password} hint="The player or club signs in with this password and can change it later.">
        <div class="rg-password">
          <input id={`${idPrefix}-pw`} type={show ? 'text' : 'password'} autocomplete="new-password" value={password} maxLength={72} onInput={(event) => onChange('password', event.currentTarget.value)} />
          <button type="button" class="rg-password__toggle" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow((v) => !v)}><i class={`fas ${show ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true"></i></button>
        </div>
      </Field>
      <Field id={`${idPrefix}-pw2`} label="Confirm password" required error={errors.confirm_password}>
        <input id={`${idPrefix}-pw2`} type={show ? 'text' : 'password'} autocomplete="new-password" value={confirm} maxLength={72} onInput={(event) => onChange('confirm_password', event.currentTarget.value)} />
      </Field>
    </div>
  );
}

/** Consent recorded on the account: which versions were accepted, and when. */
export function LegalConsent({ id, checked, onChange, subject, error }: { id: string; checked: boolean; onChange: (v: boolean) => void; subject: string; error?: string }) {
  return (
    <div class={`rg-consent ${error ? 'has-error' : ''}`}>
      <label for={id}>
        <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
        <span>I confirm that {subject} has read and accepted the EnejiStats <a href="/terms-privacy" target="_blank" rel="noopener">Terms of Service</a> and <a href="/privacy-terms" target="_blank" rel="noopener">Privacy Policy</a> (version {LEGAL_VERSION}), and agreed to be registered by me.</span>
      </label>
      {error ? <div class="rg-error" role="alert">{error}</div> : null}
    </div>
  );
}
export const legalRecord = (): string => {
  const at = new Date().toISOString();
  return JSON.stringify({ accepted: true, accepted_at: at, version: LEGAL_VERSION, channel: 'dco_dashboard', terms: { version: LEGAL_VERSION, accepted: true, accepted_at: at }, privacy: { version: LEGAL_VERSION, accepted: true, accepted_at: at } });
};

export function ImagePicker({ id, label, file, onChange, maxMb = 5, error, hint }: { id: string; label: string; file: File | null; onChange: (f: File | null) => void; maxMb?: number; error?: string; hint?: string }) {
  const [problem, setProblem] = useState('');
  const pick = (event: Event) => {
    const chosen = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (chosen && !/^image\/(jpeg|png|webp)$/.test(chosen.type)) { setProblem('Choose a JPG, PNG or WEBP image.'); onChange(null); return; }
    if (chosen && chosen.size > maxMb * 1024 * 1024) { setProblem(`The image must be ${maxMb} MB or smaller.`); onChange(null); return; }
    setProblem(''); onChange(chosen);
  };
  return (
    <Field id={id} label={label} error={error || problem} hint={file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : hint}>
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} />
    </Field>
  );
}

/** Type-ahead over a server directory (clubs, venues). Only real records can be chosen. */
export function DirectorySearch<T extends Dict>({ id, label, placeholder, search, describe, selected, onSelect, required, error, hint }: {
  id: string; label: string; placeholder: string; search: (q: string, signal: AbortSignal) => Promise<T[]>; describe: (item: T) => { title: string; detail: string };
  selected: T | null; onSelect: (item: T | null) => void; required?: boolean; error?: string; hint?: string;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<T[] | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useRef(search);
  run.current = search;
  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) { setResults(null); return undefined; }
    const controller = new AbortController();
    setBusy(true);
    const timer = window.setTimeout(() => {
      run.current(q, controller.signal).then((items) => setResults(items)).catch((failure) => { if (!isAbortError(failure)) setResults([]); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term]);
  if (selected) {
    const { title, detail } = describe(selected);
    return (
      <Field id={id} label={label} required={required} error={error}>
        <div class="rg-picked"><span><strong>{title}</strong>{detail ? <small>{detail}</small> : null}</span><button type="button" id={id} class="btn btn-sm btn-outline" onClick={() => { onSelect(null); setTerm(''); }}>Change</button></div>
      </Field>
    );
  }
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <input id={id} type="search" role="combobox" aria-expanded={!!results} aria-controls={`${id}-list`} autocomplete="off" value={term} placeholder={placeholder} onInput={(event) => setTerm(event.currentTarget.value)} />
      {results ? (
        <ul id={`${id}-list`} class="rg-results" role="listbox">
          {busy && !results.length ? <li class="dc-muted">Searching…</li> : null}
          {!busy && !results.length ? <li class="dc-muted">No match found.</li> : null}
          {results.map((item, index) => { const { title, detail } = describe(item); return <li key={index} role="option" aria-selected="false"><button type="button" onClick={() => { onSelect(item); setResults(null); }}><strong>{title}</strong>{detail ? <small>{detail}</small> : null}</button></li>; })}
        </ul>
      ) : null}
    </Field>
  );
}
