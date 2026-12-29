/**
 * Small presentation primitives used by every admin tab: status badges,
 * summary tiles, section cards, labelled fields, key/value lists, server-side
 * pagination and the loading / error wrapper around live data.
 */
import type { ComponentChildren, JSX } from 'preact';
import { useState } from 'preact/hooks';
import { copyText, DASH, fmtCount, human, initials, statusTone } from '../lib/format';
import EmptyState from './EmptyState';
import EnejiLoader from './EnejiLoader';

export function StatusBadge({ value, label }: { value: unknown; label?: string }) {
  const raw = String(value ?? '').trim();
  return <span class={`pill pill-${statusTone(raw)}`}>{label ?? (raw ? human(raw) : 'Unknown')}</span>;
}

export function RoleBadge({ role }: { role: unknown }) {
  const value = String(role ?? '').trim();
  return value ? <span class="pill pill-role">{human(value)}</span> : null;
}

export interface KpiProps { label: string; value: ComponentChildren; icon: string; tone?: 'blue' | 'green' | 'amber' | 'red' | 'violet' | 'gold'; hint?: ComponentChildren; onClick?: () => void; }
export function Kpi({ label, value, icon, tone = 'blue', hint, onClick }: KpiProps) {
  const content = (
    <>
      <span class="kpi__icon" aria-hidden="true"><i class={`fas ${icon}`}></i></span>
      <span class="kpi__body">
        <span class="kpi__label">{label}</span>
        <span class="kpi__value">{value}</span>
        {hint ? <span class="kpi__hint">{hint}</span> : null}
      </span>
    </>
  );
  return onClick
    ? <button type="button" class={`kpi kpi--${tone} kpi--link`} onClick={onClick}>{content}</button>
    : <div class={`kpi kpi--${tone}`}>{content}</div>;
}

export function Section({ title, icon, note, actions, children, flush }: { title: ComponentChildren; icon?: string; note?: ComponentChildren; actions?: ComponentChildren; children: ComponentChildren; flush?: boolean }) {
  return (
    <section class={`card section${flush ? ' section--flush' : ''}`}>
      <header class="section__head">
        <div class="section__titles">
          <h2 class="card-title">{icon ? <i class={`fas ${icon}`} aria-hidden="true"></i> : null}{title}</h2>
          {note ? <p class="section__note">{note}</p> : null}
        </div>
        {actions ? <div class="section__actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export interface FieldProps {
  label: string; id: string; value: string | number; onChange: (value: string) => void;
  type?: string; placeholder?: string; required?: boolean; disabled?: boolean; hint?: string; rows?: number;
  options?: (string | { value: string; label: string })[]; min?: number; max?: number; step?: number | string;
  autoComplete?: string; maxLength?: number; inputMode?: JSX.HTMLAttributes<HTMLInputElement>['inputMode']; wide?: boolean;
}
export function Field(props: FieldProps) {
  const { label, id, value, onChange, type = 'text', hint, options, rows, wide, ...rest } = props;
  const onInput = (event: Event) => onChange((event.currentTarget as HTMLInputElement).value);
  return (
    <div class={`form-group${wide ? ' form-group--wide' : ''}`}>
      <label for={id}>{label}{rest.required ? <span class="req" aria-hidden="true"> *</span> : null}</label>
      {options ? (
        <select id={id} value={String(value)} onChange={onInput} required={rest.required} disabled={rest.disabled}>
          {options.map((option) => {
            const item = typeof option === 'string' ? { value: option, label: option ? human(option) : 'All' } : option;
            return <option key={item.value} value={item.value}>{item.label}</option>;
          })}
        </select>
      ) : rows ? (
        <textarea id={id} rows={rows} value={String(value)} onInput={onInput} placeholder={rest.placeholder} required={rest.required} disabled={rest.disabled} maxLength={rest.maxLength}></textarea>
      ) : (
        <input id={id} type={type} value={value} onInput={onInput} placeholder={rest.placeholder} required={rest.required} disabled={rest.disabled}
          min={rest.min} max={rest.max} step={rest.step} maxLength={rest.maxLength} inputMode={rest.inputMode} autoComplete={rest.autoComplete ?? 'off'} />
      )}
      {hint ? <small class="field-hint">{hint}</small> : null}
    </div>
  );
}

/** Key/value list; rows whose value is empty are left out so cards never show blank lines. */
export function KeyValues({ items, columns = 2 }: { items: [string, ComponentChildren][]; columns?: 1 | 2 | 3 }) {
  const shown = items.filter(([, value]) => value !== null && value !== undefined && value !== '' && value !== DASH && value !== false);
  if (!shown.length) return null;
  return (
    <dl class={`facts facts--${columns}`}>
      {shown.map(([label, value]) => <div class={`fact${/email|address|instructions|reason|note/i.test(label) ? ' fact--wide' : ''}`} key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export function Avatar({ name, tone = 'blue' }: { name: string; tone?: 'blue' | 'gold' }) {
  return <span class={`avatar avatar--${tone}`} aria-hidden="true">{initials(name)}</span>;
}

export function Identity({ name, sub, tone }: { name: string; sub?: ComponentChildren; tone?: 'blue' | 'gold' }) {
  return (
    <span class="identity">
      <Avatar name={name} tone={tone} />
      <span class="identity__text"><strong>{name}</strong>{sub ? <small>{sub}</small> : null}</span>
    </span>
  );
}

export function CopyText({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return <span>{DASH}</span>;
  return (
    <button type="button" class="copy" title={`${label}: ${value}`} onClick={async (event) => {
      event.stopPropagation();
      if (await copyText(value)) { setDone(true); window.setTimeout(() => setDone(false), 1500); }
    }}>
      <span class="ad-mono">{value}</span><i class={`fas ${done ? 'fa-check' : 'fa-copy'}`} aria-hidden="true"></i>
      <span class="sr-only">{done ? 'Copied' : label}</span>
    </button>
  );
}

/** Pagination for lists the server pages (total comes from the API). */
export function Pager({ page, pageSize, total, onPage, busy }: { page: number; pageSize: number; total: number; onPage: (page: number) => void; busy?: boolean }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize && page === 1) return total ? <p class="pager-note">{fmtCount(total)} {total === 1 ? 'record' : 'records'}</p> : null;
  const from = (page - 1) * pageSize + 1;
  return (
    <nav class="pagination" aria-label="Pages">
      <button type="button" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span aria-live="polite">{fmtCount(from)}–{fmtCount(Math.min(total, page * pageSize))} of {fmtCount(total)} · Page {page} of {pages}</span>
      <button type="button" disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}

/** Filter chips: one choice at a time, with optional counts. */
export function Chips<T extends string>({ items, active, onChange, label }: { items: { id: T; label: string; count?: number }[]; active: T; onChange: (id: T) => void; label: string }) {
  return (
    <div class="filter-bar" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} type="button" class={`filter-btn ${item.id === active ? 'active' : ''}`} aria-pressed={item.id === active} onClick={() => onChange(item.id)}>
          {item.label}{item.count !== undefined ? <span class="filter-count">{fmtCount(item.count)}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Honest wrapper for live data: loader first, an error with retry, otherwise the content. */
export function Live({ loading, error, onRetry, label, hasData, children }: { loading: boolean; error: string; onRetry: () => void; label: string; hasData: boolean; children: ComponentChildren }) {
  if (loading && !hasData) return <EnejiLoader variant="inline" label={label} />;
  if (error && !hasData) return <EmptyState tone="error" title="This section could not be loaded" hint={error} onRetry={onRetry} />;
  return (
    <div class={`live${loading ? ' live--busy' : ''}`} aria-busy={loading}>
      {error ? <div class="info-note info-note--warn" role="alert"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Showing the last loaded data. Refresh failed: {error}</div> : null}
      {children}
    </div>
  );
}

export function RefreshButton({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <button type="button" class="btn btn-outline btn-sm" onClick={onClick} disabled={busy}>
      <i class={`fas fa-rotate-right${busy ? ' fa-spin' : ''}`} aria-hidden="true"></i> Refresh
    </button>
  );
}

export function Busy({ busy, children, idle }: { busy: boolean; children?: ComponentChildren; idle: ComponentChildren }) {
  return <>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> {children ?? 'Working…'}</> : idle}</>;
}
