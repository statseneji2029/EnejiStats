/**
 * CataloguePicker — search-and-select field for a competition or a player / club level.
 *
 * Both lists are the platform's catalogues (backend/app/catalogue_routes.py):
 * competitions are registered by the Communications Officer or the admin, levels
 * by the admin. Nothing is typed freely, so one competition or level can never be
 * saved under two spellings. Results are shown as cards (name, details, catalogue
 * ID) and the chosen entry stays visible as a card until "Change" is pressed.
 *
 * This file belongs to this dashboard only (each dashboard keeps its own copy).
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import './catalogue-picker.css';

export interface CatalogueEntry {
  id: string; canonical_id: string; name: string;
  category?: string; age_group?: string; status?: string; place?: string; start_date?: string; end_date?: string; organiser?: string;
  applies_to?: string[]; pricing_level?: string; description?: string;
}
export type CatalogueKind = 'competition' | 'level';

const words = (value: string): string => value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

/** The detail line of a card: what tells two similar entries apart. */
export const catalogueMeta = (kind: CatalogueKind, entry: CatalogueEntry): string => (kind === 'competition'
  ? [entry.category, entry.age_group, entry.place, entry.start_date ? `${entry.start_date}${entry.end_date ? ` – ${entry.end_date}` : ''}` : '', entry.status]
  : [entry.description, entry.applies_to?.length === 1 ? `${words(entry.applies_to[0])}s only` : '', entry.pricing_level ? `Priced as ${words(entry.pricing_level)}` : '']
).filter(Boolean).join(' · ');

async function search(kind: CatalogueKind, term: string, appliesTo: string | undefined, signal: AbortSignal): Promise<CatalogueEntry[]> {
  const params = new URLSearchParams();
  if (term) params.set('q', term);
  if (kind === 'level' && appliesTo) params.set('applies_to', appliesTo);
  if (kind === 'competition') params.set('limit', '20');
  const response = await fetch(`/api/catalogue/${kind === 'competition' ? 'competitions' : 'levels'}?${params}`, { headers: { Accept: 'application/json' }, credentials: 'include', signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  const rows = kind === 'competition' ? payload?.competitions : payload?.levels;
  return Array.isArray(rows) ? rows : [];
}

/** Names of the catalogue's levels, for filters. `error` is set when the list could not be loaded. */
export function useLevelNames(appliesTo?: 'player' | 'club'): { names: string[]; loading: boolean; error: boolean } {
  const [state, setState] = useState<{ names: string[]; loading: boolean; error: boolean }>({ names: [], loading: true, error: false });
  useEffect(() => {
    const controller = new AbortController();
    search('level', '', appliesTo, controller.signal)
      .then((rows) => setState({ names: rows.map((row) => row.name), loading: false, error: false }))
      .catch(() => { if (!controller.signal.aborted) setState({ names: [], loading: false, error: true }); });
    return () => controller.abort();
  }, [appliesTo]);
  return state;
}

export interface CataloguePickerProps {
  kind: CatalogueKind;
  id: string;
  /** Name of the chosen entry ('' when nothing is chosen). */
  value: string;
  /** Called with the entry's name and the entry itself, or ('', null) when the choice is cleared. */
  onPick: (name: string, entry: CatalogueEntry | null) => void;
  label?: string;
  appliesTo?: 'player' | 'club';
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  hint?: string;
  error?: string;
}

export default function CataloguePicker({ kind, id, value, onPick, label, appliesTo, required, disabled, placeholder, hint, error }: CataloguePickerProps) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<CatalogueEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<CatalogueEntry | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const noun = kind === 'competition' ? 'competition' : 'level';

  // Search while the list is open; the previous request is cancelled when the text changes.
  useEffect(() => {
    if (!open || value) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setFailed(false);
      search(kind, text.trim(), appliesTo, controller.signal)
        .then(setRows)
        .catch(() => { if (!controller.signal.aborted) { setRows([]); setFailed(true); } });
    }, text ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, text, kind, appliesTo, value]);

  // A value that came from a saved record: look its card up once so the details can be shown.
  useEffect(() => {
    if (!value || chosen?.name === value) return undefined;
    const controller = new AbortController();
    search(kind, value, appliesTo, controller.signal)
      .then((found) => setChosen(found.find((row) => row.name.toLowerCase() === value.toLowerCase()) ?? null))
      .catch(() => undefined);
    return () => controller.abort();
  }, [value, kind, appliesTo]);

  useEffect(() => {
    if (!open) return undefined;
    const away = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const pick = (entry: CatalogueEntry) => { setChosen(entry); setOpen(false); setText(''); onPick(entry.name, entry); };
  const clear = () => { setChosen(null); setRows(null); onPick('', null); setOpen(true); };
  const heading = label ? <label class="ecp__label" for={id}>{label}{required ? <span class="ecp__req" aria-hidden="true"> *</span> : null}</label> : null;

  if (value) {
    const card = chosen && chosen.name.toLowerCase() === value.toLowerCase() ? chosen : null;
    const meta = card ? catalogueMeta(kind, card) : '';
    return (
      <div class="ecp">
        {heading}
        <div class="ecp__chosen">
          <span class="ecp__icon" aria-hidden="true"><i class={`fas ${kind === 'competition' ? 'fa-trophy' : 'fa-layer-group'}`}></i></span>
          <span class="ecp__text"><strong>{value}</strong>{meta ? <small>{meta}</small> : null}{card?.canonical_id ? <small class="ecp__id">{card.canonical_id}</small> : null}</span>
          <button type="button" id={id} class="ecp__change" onClick={clear} disabled={disabled}>Change</button>
        </div>
        {error ? <small class="ecp__error" role="alert">{error}</small> : hint ? <small class="ecp__hint">{hint}</small> : null}
      </div>
    );
  }

  return (
    <div class="ecp" ref={box} onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}>
      {heading}
      <input id={id} class="ecp__input" type="search" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-invalid={error ? true : undefined}
        value={text} autoComplete="off" disabled={disabled} required={required}
        placeholder={placeholder ?? (kind === 'competition' ? 'Search registered competitions' : 'Search levels')}
        onFocus={() => setOpen(true)} onInput={(event) => { setText(event.currentTarget.value); setOpen(true); }} />
      {open ? (
        <ul class="ecp__list" id={`${id}-list`} role="listbox" aria-label={`${words(noun)} results`}>
          {rows === null ? <li class="ecp__note">Searching…</li>
            : failed ? <li class="ecp__note ecp__note--bad">The {noun} list could not be loaded. Check your connection and try again.</li>
            : rows.length ? rows.map((entry) => {
              const meta = catalogueMeta(kind, entry);
              return (
                <li key={entry.id} role="presentation">
                  <button type="button" role="option" aria-selected="false" class="ecp__option" onClick={() => pick(entry)}>
                    <span class="ecp__icon" aria-hidden="true"><i class={`fas ${kind === 'competition' ? 'fa-trophy' : 'fa-layer-group'}`}></i></span>
                    <span class="ecp__text"><strong>{entry.name}</strong>{meta ? <small>{meta}</small> : null}{entry.canonical_id ? <small class="ecp__id">{entry.canonical_id}</small> : null}</span>
                  </button>
                </li>
              );
            })
            : <li class="ecp__note">{text.trim()
              ? `No registered ${noun} matches “${text.trim()}”.`
              : `No ${noun} has been registered yet.`} {kind === 'competition'
              ? 'Competitions are registered by the Communications Officer or the admin.'
              : 'Levels are created by the admin.'}</li>}
        </ul>
      ) : null}
      {error ? <small class="ecp__error" role="alert">{error}</small> : hint ? <small class="ecp__hint">{hint}</small> : null}
    </div>
  );
}
