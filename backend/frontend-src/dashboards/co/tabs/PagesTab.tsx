/** Website Pages — edit the text, rich content and structured lists the public site shows. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { pageApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ListEditor from '../components/ListEditor';
import RichEditor from '../components/RichEditor';
import { BusyButton } from '../components/ui';
import { errorText } from '../lib/format';
import { PAGES, type SectionDef } from '../lib/pages';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

export default function PagesTab({ active }: { active: boolean }) {
  const { toast, refresh } = useDash();
  const [slug, setSlug] = useState(PAGES[0].slug);
  const [reloadKey, setReloadKey] = useState(0);
  const page = useLoad((signal) => pageApi.get(slug, signal), [slug, reloadKey], active);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [leave, setLeave] = useState('');
  const def = PAGES.find((item) => item.slug === slug) ?? PAGES[0];

  const saved = useMemo(() => Object.fromEntries((page.data?.sections ?? []).map((section) => [section.key, String(section.value ?? '')])) as Record<string, string>, [page.data]);
  useEffect(() => { setDraft({}); setFailed({}); }, [slug, page.data]);
  const valueOf = (key: string) => (key in draft ? draft[key] : saved[key] ?? '');
  const dirtyKeys = Object.keys(draft).filter((key) => draft[key] !== (saved[key] ?? ''));
  const change = (key: string) => (value: string) => setDraft((current) => ({ ...current, [key]: value }));

  // A reload or closed tab with unsaved edits asks first.
  useEffect(() => {
    if (!dirtyKeys.length) return undefined;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyKeys.length]);

  const choose = (next: string) => { if (next === slug) return; if (dirtyKeys.length) setLeave(next); else setSlug(next); };
  const upload = (section: string) => (file: File) => pageApi.image(slug, section, file).then((result) => result.url);

  const save = async () => {
    if (!dirtyKeys.length || saving) return;
    setSaving(true);
    const errors: Record<string, string> = {};
    for (const key of dirtyKeys) {
      try { await pageApi.save(slug, key, draft[key]); } catch (failure) { errors[key] = errorText(failure); }
    }
    setSaving(false);
    setFailed(errors);
    const bad = Object.keys(errors).length;
    if (bad) toast(`${bad} section${bad === 1 ? '' : 's'} could not be saved. Your text is still here.`, 'error');
    else toast(`${def.label} saved. The public site shows the new content now.`, 'success');
    if (bad < dirtyKeys.length) { refresh(); if (!bad) setReloadKey((n) => n + 1); }
  };

  const editor = (section: SectionDef) => {
    const id = `co-sec-${slug}-${section.key}`;
    const value = valueOf(section.key);
    if (section.kind === 'text') {
      return value.length > 90
        ? <textarea id={id} rows={3} value={value} onInput={(event) => change(section.key)(event.currentTarget.value)}></textarea>
        : <input id={id} type="text" value={value} onInput={(event) => change(section.key)(event.currentTarget.value)} />;
    }
    if (section.kind === 'rich') return <RichEditor label={section.label} value={value} onChange={change(section.key)} onImage={upload(section.key)} />;
    return <ListEditor kind={section.kind} label={section.label} value={value} onChange={change(section.key)} onImage={upload(section.key)} />;
  };

  return (
    <div class="co-pages">
      <nav class="card co-pagelist" aria-label="Website pages">
        {PAGES.map((item) => (
          <button key={item.slug} type="button" aria-current={item.slug === slug ? 'true' : undefined} onClick={() => choose(item.slug)}>
            <i class={`fas ${item.icon}`} aria-hidden="true"></i> {item.label}
          </button>
        ))}
      </nav>
      <div>
        <div class="card">
          <div class="co-head">
            <div>
              <h2 class="co-head__title"><i class={`fas ${def.icon}`} aria-hidden="true"></i> {def.label}</h2>
              <p class="co-head__note">{page.data?.updated_at ? `Last saved ${page.data.updated_at}` : 'Not edited yet'}</p>
            </div>
            <div class="co-head__actions"><a class="btn btn-ghost btn-sm" href={def.publicUrl} target="_blank" rel="noopener"><i class="fas fa-up-right-from-square" aria-hidden="true"></i> View page</a></div>
          </div>
        </div>
        {page.data === null ? (
          page.error ? <div class="card"><EmptyState tone="error" title="This page could not be loaded" hint={page.error} onRetry={page.reload} /></div> : <EnejiLoader label={`Loading ${def.label}…`} />
        ) : (
          <>
            {def.groups.map((group) => (
              <section class="co-group" key={group.title}>
                <h3>{group.title}</h3>
                {group.sections.map((section) => {
                  const dirty = dirtyKeys.includes(section.key);
                  return (
                    <div key={section.key} class={`co-section ${dirty ? 'co-dirty' : ''}`}>
                      <div class="co-section__head">
                        {section.kind === 'text' ? <label for={`co-sec-${slug}-${section.key}`}>{section.label}</label> : <span class="co-section__label">{section.label}</span>}
                        <span class="co-muted">{failed[section.key] ? <span class="co-reason">{failed[section.key]}</span> : dirty ? 'Edited — not saved' : valueOf(section.key) ? '' : 'Empty'}</span>
                      </div>
                      {editor(section)}
                      {section.help ? <p class="co-field__hint">{section.help}</p> : null}
                    </div>
                  );
                })}
              </section>
            ))}
            <div class="co-savebar" role="status">
              <span>{dirtyKeys.length ? `${dirtyKeys.length} unsaved change${dirtyKeys.length === 1 ? '' : 's'}` : 'Everything is saved'}</span>
              <span class="btn-row">
                <button type="button" class="btn btn-outline btn-sm" disabled={!dirtyKeys.length || saving} onClick={() => { setDraft({}); setFailed({}); }}>Discard</button>
                <BusyButton busy={saving} disabled={!dirtyKeys.length} onClick={save} class="btn btn-primary btn-sm" busyLabel="Saving…"><i class="fas fa-floppy-disk" aria-hidden="true"></i> Save changes</BusyButton>
              </span>
            </div>
          </>
        )}
      </div>
      {leave ? (
        <ConfirmDialog title="Leave without saving?" icon="fa-triangle-exclamation" danger confirmLabel="Discard changes"
          message={`You have ${dirtyKeys.length} unsaved change${dirtyKeys.length === 1 ? '' : 's'} on ${def.label}.`}
          onConfirm={() => { setSlug(leave); setLeave(''); }} onCancel={() => setLeave('')} />
      ) : null}
    </div>
  );
}
