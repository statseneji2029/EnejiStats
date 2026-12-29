/** ListEditor — edits a section stored as a JSON list (cards, paragraphs, tabs, team members) without showing JSON. */
import { useRef, useState } from 'preact/hooks';
import { LIST_FIELDS, type SectionKind } from '../lib/pages';
import type { Dict } from '../types';

export function parseList(value: string): { items: any[]; error: string } {
  if (!value.trim()) return { items: [], error: '' };
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? { items: parsed, error: '' } : { items: [], error: 'The saved content is not a list.' };
  } catch {
    return { items: [], error: 'The saved content could not be read. Saving will replace it.' };
  }
}

export default function ListEditor({ kind, value, onChange, label, onImage }: {
  kind: Exclude<SectionKind, 'text' | 'rich'>; value: string; onChange: (json: string) => void; label: string; onImage?: (file: File) => Promise<string>;
}) {
  const { items, error } = parseList(value);
  const [uploading, setUploading] = useState(-1);
  const [uploadError, setUploadError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const target = useRef<{ index: number; key: string } | null>(null);
  const write = (next: any[]) => onChange(JSON.stringify(next));
  const move = (index: number, delta: number) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    write(next);
  };
  const remove = (index: number) => write(items.filter((_, position) => position !== index));

  if (kind === 'paragraphs') {
    return (
      <div class="co-list">
        {error ? <p class="co-field__error" role="alert">{error}</p> : null}
        {items.map((paragraph, index) => (
          <div class="co-list__item" key={index}>
            <div class="co-list__tools">
              <span>Paragraph {index + 1}</span>
              <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
              <button type="button" aria-label="Move down" disabled={index === items.length - 1} onClick={() => move(index, 1)}><i class="fas fa-arrow-down" aria-hidden="true"></i></button>
              <button type="button" aria-label={`Remove paragraph ${index + 1}`} onClick={() => remove(index)}><i class="fas fa-trash" aria-hidden="true"></i></button>
            </div>
            <textarea rows={4} aria-label={`${label} ${index + 1}`} value={String(paragraph ?? '')} onInput={(event) => write(items.map((item, position) => (position === index ? event.currentTarget.value : item)))}></textarea>
          </div>
        ))}
        <button type="button" class="btn btn-outline btn-sm" onClick={() => write([...items, ''])}><i class="fas fa-plus" aria-hidden="true"></i> Add paragraph</button>
      </div>
    );
  }

  const fields = LIST_FIELDS[kind];
  const setField = (index: number, key: string, fieldValue: unknown) => write(items.map((item, position) => (position === index ? { ...(item as Dict), [key]: fieldValue } : item)));
  const pick = (index: number, key: string) => { target.current = { index, key }; file.current?.click(); };
  const upload = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const picked = input.files?.[0];
    input.value = '';
    const where = target.current;
    if (!picked || !where || !onImage) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(picked.type) || picked.size > 5 * 1024 * 1024) { setUploadError('Choose a JPG, PNG or WebP image under 5 MB.'); return; }
    setUploading(where.index);
    setUploadError('');
    try { setField(where.index, where.key, await onImage(picked)); }
    catch (failure) { setUploadError(failure instanceof Error ? failure.message : 'The image could not be uploaded.'); }
    finally { setUploading(-1); }
  };
  const blank = () => {
    const item: Dict = Object.fromEntries(fields.map((field) => [field.key, field.kind === 'lines' ? [] : '']));
    if (kind === 'tabs') item.id = `tab_${Date.now().toString(36)}`;
    return item;
  };

  return (
    <div class="co-list">
      {error ? <p class="co-field__error" role="alert">{error}</p> : null}
      {uploadError ? <p class="co-field__error" role="alert">{uploadError}</p> : null}
      <input ref={file} type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" aria-label="Choose an image" onChange={upload} />
      {items.map((raw, index) => {
        const item = (raw ?? {}) as Dict;
        return (
          <div class="co-list__item" key={item.id ?? index}>
            <div class="co-list__tools">
              <span>{String(item.title || item.name || item.label || `Item ${index + 1}`)}</span>
              <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
              <button type="button" aria-label="Move down" disabled={index === items.length - 1} onClick={() => move(index, 1)}><i class="fas fa-arrow-down" aria-hidden="true"></i></button>
              <button type="button" aria-label={`Remove item ${index + 1}`} onClick={() => remove(index)}><i class="fas fa-trash" aria-hidden="true"></i></button>
            </div>
            <div class="form-row">
              {fields.map((field) => {
                const id = `co-${label.replace(/\W+/g, '-')}-${index}-${field.key}`;
                const current = item[field.key];
                return (
                  <div class="form-group" key={field.key} style={field.kind === 'area' || field.kind === 'lines' ? 'grid-column:1 / -1;' : undefined}>
                    <label for={id}>{field.label}</label>
                    {field.kind === 'input' ? <input id={id} type="text" value={String(current ?? '')} onInput={(event) => setField(index, field.key, event.currentTarget.value)} /> : null}
                    {field.kind === 'area' ? <textarea id={id} rows={3} value={String(current ?? '')} onInput={(event) => setField(index, field.key, event.currentTarget.value)}></textarea> : null}
                    {field.kind === 'lines' ? <textarea id={id} rows={4} value={Array.isArray(current) ? current.join('\n') : String(current ?? '')} onInput={(event) => setField(index, field.key, event.currentTarget.value.split('\n').map((line) => line.trim()).filter(Boolean))}></textarea> : null}
                    {field.kind === 'image' ? (
                      <div class="co-image-field">
                        {current ? <img src={String(current)} alt="" loading="lazy" /> : <span class="co-image-field__none"><i class="fas fa-user" aria-hidden="true"></i></span>}
                        <button type="button" id={id} class="btn btn-outline btn-sm" disabled={uploading === index || !onImage} onClick={() => pick(index, field.key)}>{uploading === index ? 'Uploading…' : current ? 'Replace' : 'Upload'}</button>
                        {current ? <button type="button" class="btn btn-ghost btn-sm" onClick={() => setField(index, field.key, '')}>Remove</button> : null}
                      </div>
                    ) : null}
                    {field.help ? <p class="co-field__hint">{field.help}</p> : null}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      <button type="button" class="btn btn-outline btn-sm" onClick={() => write([...items, blank()])}><i class="fas fa-plus" aria-hidden="true"></i> Add item</button>
    </div>
  );
}
