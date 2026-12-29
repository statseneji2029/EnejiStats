/** Building blocks for the pricing editors: the level and plan vocabulary, a numeric cell and a price matrix. */
import type { ComponentChildren } from 'preact';
import { human } from '../../lib/format';
import type { Dict } from '../../types';

/** Same order as pricing_module.CANONICAL_LEVELS / CANONICAL_PLAN_KEYS. */
export const LEVELS = ['professional', 'semi_professional', 'academy', 'university', 'local', 'other'] as const;
export const PLANS = ['monthly', 'quarterly', 'annual'] as const;
export const TIERS = ['tier1', 'tier2', 'tier3'] as const;
export const levelLabel = (level: string): string => (level === 'semi_professional' ? 'Semi-professional' : level === 'local' ? 'Local / grassroots' : human(level));

export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value ?? null)) as T;
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Set a value deep inside an object without mutating the original (path of keys). */
export const setIn = (source: Dict, path: (string | number)[], value: unknown): Dict => {
  const root: any = Array.isArray(source) ? [...source] : { ...(source ?? {}) };
  let node = root;
  path.forEach((key, index) => {
    if (index === path.length - 1) { node[key] = value; return; }
    const child = node[key];
    node[key] = Array.isArray(child) ? [...child] : { ...(child ?? {}) };
    node = node[key];
  });
  return root;
};
export const getIn = (source: any, path: (string | number)[]): any => path.reduce((node, key) => (node === null || node === undefined ? undefined : node[key]), source);

/** A number is valid when it is finite and inside the allowed range. Empty cells are stored as null. */
export const isNumber = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min;

export interface NumCellProps { value: unknown; onChange: (value: number | null) => void; label: string; min?: number; max?: number; step?: number | string; prefix?: string; invalid?: boolean; integer?: boolean; disabled?: boolean; /** An empty cell is acceptable (e.g. a value to apply in bulk). */ optional?: boolean; }
export function NumCell({ value, onChange, label, min = 0, max, step, prefix, invalid, integer, disabled, optional }: NumCellProps) {
  const empty = value === null || value === undefined;
  const bad = optional && empty ? false : invalid || !isNumber(value, min) || (max !== undefined && (value as number) > max) || (integer && !Number.isInteger(value));
  return (
    <span class={`num${bad ? ' num--bad' : ''}${prefix ? ' num--prefix' : ''}`}>
      {prefix ? <span class="num__prefix" aria-hidden="true">{prefix}</span> : null}
      <input type="number" inputMode="decimal" aria-label={label} aria-invalid={bad} value={typeof value === 'number' && Number.isFinite(value) ? value : ''} min={min} max={max} step={step ?? (integer ? 1 : 'any')} disabled={disabled}
        onInput={(event) => { const raw = event.currentTarget.value; onChange(raw === '' ? null : Number(raw)); }} />
    </span>
  );
}

/** Rows × columns of numbers, e.g. levels × plans. `read`/`write` map a cell to its place in the settings object. */
export function Matrix({ caption, rows, columns, corner, read, write, prefix, integer, min, cellInvalid, rowNote }: {
  caption: string; corner: string; rows: { key: string; label: string }[]; columns: { key: string; label: string }[];
  read: (row: string, column: string) => unknown; write: (row: string, column: string, value: number | null) => void;
  prefix?: string; integer?: boolean; min?: number; cellInvalid?: (row: string, column: string) => boolean; rowNote?: (row: string) => ComponentChildren;
}) {
  return (
    <div class="table-scroll">
      <table class="price-table">
        <caption class="sr-only">{caption}</caption>
        <thead><tr><th scope="col">{corner}</th>{columns.map((column) => <th key={column.key} scope="col">{column.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}{rowNote ? rowNote(row.key) : null}</th>
              {columns.map((column) => (
                <td key={column.key}><NumCell label={`${caption}: ${row.label}, ${column.label}`} value={read(row.key, column.key)} prefix={prefix} integer={integer} min={min} invalid={cellInvalid?.(row.key, column.key)} onChange={(value) => write(row.key, column.key, value)} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Group({ title, note, children }: { title: string; note?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="group">
      <div class="group__head"><h3>{title}</h3>{note ? <p>{note}</p> : null}</div>
      {children}
    </div>
  );
}

export const LEVEL_ROWS = LEVELS.map((level) => ({ key: level, label: levelLabel(level) }));
export const PLAN_COLUMNS = PLANS.map((plan) => ({ key: plan, label: human(plan) }));

export interface EditorProps { draft: Dict; change: (path: (string | number)[], value: unknown) => void; }
