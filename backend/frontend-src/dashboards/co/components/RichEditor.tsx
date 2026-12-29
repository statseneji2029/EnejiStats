/**
 * RichEditor — a small formatting editor for page sections (bold, italic, headings, lists, links, images).
 * The server sanitises what is saved; the editor only produces simple markup.
 */
import { useEffect, useRef, useState } from 'preact/hooks';

export interface RichEditorProps { value: string; onChange: (html: string) => void; label: string; onImage?: (file: File) => Promise<string>; disabled?: boolean; }

const TOOLS: [string, string, string, string?][] = [
  ['bold', 'fa-bold', 'Bold'], ['italic', 'fa-italic', 'Italic'], ['underline', 'fa-underline', 'Underline'],
  ['formatBlock', 'fa-heading', 'Heading', 'h3'], ['formatBlock', 'fa-paragraph', 'Paragraph', 'p'],
  ['insertUnorderedList', 'fa-list-ul', 'Bulleted list'], ['insertOrderedList', 'fa-list-ol', 'Numbered list'],
  ['removeFormat', 'fa-eraser', 'Clear formatting'],
];

export default function RichEditor({ value, onChange, label, onImage, disabled }: RichEditorProps) {
  const box = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Only write into the box when the value changed from outside (load, discard), never while typing.
  useEffect(() => { if (box.current && box.current.innerHTML !== value) box.current.innerHTML = value; }, [value]);

  const emit = () => { if (box.current) onChange(box.current.innerHTML); };
  const run = (command: string, argument?: string) => { box.current?.focus(); document.execCommand(command, false, argument); emit(); };
  const link = () => {
    const url = window.prompt('Link address (https://…)');
    if (!url) return;
    if (!/^(https?:\/\/|\/|mailto:)/i.test(url.trim())) { setError('Links must start with https://, / or mailto:'); return; }
    setError('');
    run('createLink', url.trim());
  };
  const upload = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    const picked = input.files?.[0];
    input.value = '';
    if (!picked || !onImage) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(picked.type)) { setError('Choose a JPG, PNG or WebP image.'); return; }
    if (picked.size > 5 * 1024 * 1024) { setError('The image must be smaller than 5 MB.'); return; }
    setBusy(true);
    setError('');
    try { const url = await onImage(picked); run('insertImage', url); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The image could not be uploaded.'); }
    finally { setBusy(false); }
  };

  return (
    <div class={`co-rte ${disabled ? 'co-rte--off' : ''}`}>
      <div class="co-rte__bar" role="toolbar" aria-label={`${label} formatting`}>
        {TOOLS.map(([command, icon, title, argument]) => (
          <button key={title} type="button" title={title} aria-label={title} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={() => run(command, argument)}><i class={`fas ${icon}`} aria-hidden="true"></i></button>
        ))}
        <button type="button" title="Link" aria-label="Insert link" disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={link}><i class="fas fa-link" aria-hidden="true"></i></button>
        {onImage ? (
          <>
            <input ref={file} type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" aria-label="Choose an image" onChange={upload} />
            <button type="button" title="Image" aria-label="Insert image" disabled={disabled || busy} onClick={() => file.current?.click()}><i class={`fas ${busy ? 'fa-spinner fa-spin' : 'fa-image'}`} aria-hidden="true"></i></button>
          </>
        ) : null}
      </div>
      <div ref={box} class="co-rte__box" contentEditable={!disabled} role="textbox" aria-multiline="true" aria-label={label} onInput={emit} onBlur={emit}></div>
      {error ? <p class="co-field__error" role="alert">{error}</p> : null}
    </div>
  );
}
