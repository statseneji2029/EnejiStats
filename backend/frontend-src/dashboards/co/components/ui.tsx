/** Small pieces every Communications tab uses: tags, avatars, section headers, metric tiles, key/value lists and form fields. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { initials, text } from '../lib/format';
import EmptyState from './EmptyState';
import EnejiLoader from './EnejiLoader';

export type Tone = 'grey' | 'blue' | 'green' | 'amber' | 'red' | 'violet' | 'live';

export function Tag({ tone = 'grey', icon, children }: { tone?: Tone; icon?: string; children: ComponentChildren }) {
  return <span class={`co-tag co-tag--${tone}`}>{icon ? <i class={`fas ${icon}`} aria-hidden="true"></i> : null} {children}</span>;
}

export function Avatar({ name, photo, size = 44, square }: { name: string; photo?: string | null; size?: number; square?: boolean }) {
  const [broken, setBroken] = useState('');
  const src = text(photo);
  return (
    <span class={`co-person${square ? ' co-person--square' : ''}`} style={`width:${size}px;height:${size}px;`}>
      {src && broken !== src
        ? <img src={src} alt="" decoding="async" loading="lazy" onError={() => setBroken(src)} />
        : <span class="co-person__initials" aria-hidden="true" style={`font-size:${Math.max(11, Math.round(size / 2.8))}px;`}>{initials(name)}</span>}
    </span>
  );
}

export function SectionHead({ title, icon, note, children }: { title: string; icon: string; note?: ComponentChildren; children?: ComponentChildren }) {
  return (
    <div class="co-head">
      <div>
        <h2 class="co-head__title"><i class={`fas ${icon}`} aria-hidden="true"></i> {title}</h2>
        {note ? <p class="co-head__note">{note}</p> : null}
      </div>
      {children ? <div class="co-head__actions">{children}</div> : null}
    </div>
  );
}

export function Metric({ label, value, icon, hint, tone, onClick }: { label: string; value: ComponentChildren; icon: string; hint?: string; tone?: 'alert' | 'live' | 'good'; onClick?: () => void }) {
  const body = (
    <>
      <i class={`fas ${icon} co-metric__icon`} aria-hidden="true"></i>
      <div class="metric-val">{value}</div>
      <div class="metric-lbl">{label}</div>
      {hint ? <div class="co-metric__hint">{hint}</div> : null}
    </>
  );
  const cls = `metric-card co-metric ${tone ? `co-metric--${tone}` : ''}`;
  return onClick ? <button type="button" class={cls} onClick={onClick}>{body}</button> : <div class={cls}>{body}</div>;
}

/** Shown above data that could not be refreshed, so the last good copy is never mistaken for live. */
export function Stale({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div class="co-stale" role="alert">
      <i class="fas fa-triangle-exclamation" aria-hidden="true"></i>
      <span>{error} You are seeing the last information received.</span>
      <button type="button" class="co-link" onClick={onRetry}>Retry</button>
    </div>
  );
}

/** Loading, error and empty handling around a list or a panel of live data. */
export function Loadable<T>({ state, label, empty, children }: {
  state: { data: T | null; loading: boolean; error: string; reload: () => void };
  label: string;
  empty?: (data: T) => boolean;
  children: (data: T) => ComponentChildren;
}) {
  if (state.data === null) {
    if (state.error) return <EmptyState tone="error" title={`${label} could not be loaded`} hint={state.error} onRetry={state.reload} />;
    return <EnejiLoader variant="inline" label={`Loading ${label.toLowerCase()}…`} />;
  }
  return (
    <>
      {state.error ? <Stale error={state.error} onRetry={state.reload} /> : null}
      {empty && empty(state.data) ? null : children(state.data)}
    </>
  );
}

/** A definition list of label/value pairs; pairs without a value are left out. */
export function KV({ rows }: { rows: [string, ComponentChildren][] }) {
  const shown = rows.filter(([, value]) => value !== '' && value !== null && value !== undefined && value !== false);
  if (!shown.length) return null;
  return (
    <dl class="kv-grid co-kv">
      {shown.map(([label, value]) => [<dt class="kv-k" key={`k-${label}`}>{label}</dt>, <dd class="kv-v" key={`v-${label}`}>{value}</dd>])}
    </dl>
  );
}

let fieldSerial = 0;
export interface FieldProps {
  label: string;
  value: string;
  onInput: (value: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  error?: string;
  options?: (string | { value: string; label: string })[];
  rows?: number;
  maxLength?: number;
  min?: string | number;
  max?: string | number;
  autoComplete?: string;
  inputMode?: string;
}

/** Labelled input, select or textarea with hint and inline error. */
export function Field({ label, value, onInput, type = 'text', placeholder, required, disabled, hint, error, options, rows, maxLength, min, max, autoComplete, inputMode }: FieldProps) {
  const [id] = useState(() => { fieldSerial += 1; return `co-field-${fieldSerial}`; });
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const common = { id, value, required, disabled, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy } as const;
  return (
    <div class={`form-group${error ? ' co-field--error' : ''}`}>
      <label for={id}>{label}{required ? <span class="co-req" aria-hidden="true"> *</span> : null}</label>
      {options ? (
        <select {...common} onChange={(event) => onInput(event.currentTarget.value)}>
          {options.map((option) => {
            const item = typeof option === 'string' ? { value: option, label: option } : option;
            return <option key={item.value} value={item.value}>{item.label}</option>;
          })}
        </select>
      ) : rows ? (
        <textarea {...common} rows={rows} maxLength={maxLength} placeholder={placeholder} onInput={(event) => onInput(event.currentTarget.value)}></textarea>
      ) : (
        <input {...common} type={type} placeholder={placeholder} maxLength={maxLength} min={min} max={max} autoComplete={autoComplete} inputMode={inputMode as any} onInput={(event) => onInput(event.currentTarget.value)} />
      )}
      {error ? <p id={`${id}-error`} class="co-field__error" role="alert">{error}</p> : hint ? <p id={`${id}-hint`} class="co-field__hint">{hint}</p> : null}
    </div>
  );
}

/** Submit button that shows progress and cannot be pressed twice. */
export function BusyButton({ busy, children, class: cls = 'btn btn-primary', type = 'button', disabled, onClick, busyLabel = 'Working…' }: {
  busy: boolean; children: ComponentChildren; class?: string; type?: 'button' | 'submit'; disabled?: boolean; onClick?: () => void; busyLabel?: string;
}) {
  return (
    <button type={type} class={cls} disabled={busy || disabled} onClick={onClick}>
      {busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> {busyLabel}</> : children}
    </button>
  );
}

export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <label class="co-toggle">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} />
      <span>{label}{hint ? <small>{hint}</small> : null}</span>
    </label>
  );
}
