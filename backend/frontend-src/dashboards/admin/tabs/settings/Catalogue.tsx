/**
 * Competitions and levels — the two catalogues every dashboard reads.
 *
 * Each entry has a canonical ID derived from its name, so the same competition or
 * level cannot be created twice: the server refuses an existing name (and asks for
 * confirmation when a name is only similar to an existing one). While a name is
 * typed, the form shows the entry it would duplicate and the ID it would receive.
 * Deleting is available here only — no other dashboard can delete an entry.
 */
import { useEffect, useState } from 'preact/hooks';
import { ApiError, catalogueApi, messageOf } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, CopyText, Field, Live, StatusBadge } from '../../components/ui';
import { fmtDate, human } from '../../lib/format';
import { useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Kind = 'competition' | 'level';
const USES = [{ value: 'player,club', label: 'Players and clubs' }, { value: 'player', label: 'Players only' }, { value: 'club', label: 'Clubs only' }];
const detailOf = (error: unknown): Dict => (error instanceof ApiError && error.data?.detail && typeof error.data.detail === 'object' ? error.data.detail as Dict : {});

/** Live duplicate check under the name field. */
function NameCheck({ kind, name, exclude }: { kind: Kind; name: string; exclude: string }) {
  const term = useDebounced(name.trim(), 350);
  const { data } = useLoad<Dict>((signal) => catalogueApi.check(kind, term, exclude, signal), [kind, term, exclude], term.length >= 2);
  if (term.length < 2 || !data) return null;
  if (data.exact) return <p class="info-note info-note--bad" role="alert"><strong>Already registered:</strong> “{data.exact.name}” ({data.exact.canonical_id}). It cannot be created again.</p>;
  const similar: Dict[] = Array.isArray(data.similar) ? data.similar : [];
  if (similar.length) {
    return (
      <div class="info-note info-note--warn" role="status">
        <strong>Similar {kind === 'level' ? 'levels' : 'competitions'} already exist:</strong>
        <ul class="problem-list">{similar.map((item) => <li key={item.id}>{item.name} <small>({item.canonical_id}{item.place ? ` · ${item.place}` : ''})</small></li>)}</ul>
        Save only if this is a different {kind}; you will be asked to confirm.
      </div>
    );
  }
  return <p class="info-note info-note--ok" role="status">No duplicate found. Catalogue ID: <strong>{data.canonical_id}</strong></p>;
}

function CompetitionForm({ entry, statuses, onClose, onSaved }: { entry: Dict | null; statuses: string[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useAdmin();
  const [form, setForm] = useState({
    name: String(entry?.name ?? ''), category: String(entry?.category ?? ''), ageGroup: String(entry?.age_group ?? ''), status: String(entry?.status || 'Published'),
    country: String(entry?.country ?? ''), state: String(entry?.state ?? ''), city: String(entry?.city ?? ''),
    startDate: String(entry?.start_date ?? ''), endDate: String(entry?.end_date ?? ''), organiserName: String(entry?.organiser ?? ''), description: String(entry?.description ?? ''),
  });
  const [busy, setBusy] = useState(false);
  const [confirmSimilar, setConfirmSimilar] = useState<string>('');
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  const save = async (confirmed: boolean) => {
    if (form.endDate && form.startDate && form.endDate < form.startDate) { toast('The end date is before the start date.', 'warning'); return; }
    setBusy(true);
    try {
      const payload = { ...form, confirm_distinct: confirmed };
      if (entry) await catalogueApi.updateCompetition(String(entry.id), payload); else await catalogueApi.createCompetition(payload);
      toast(entry ? 'Competition updated.' : `“${form.name.trim()}” registered. It can now be selected in every dashboard.`, 'success');
      onSaved();
    } catch (error) {
      const detail = detailOf(error);
      if (detail.code === 'similar' && !confirmed) setConfirmSimilar(String(detail.message));
      else toast(messageOf(error), 'error', 9000);
    } finally { setBusy(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-trophy" aria-hidden="true"></i> {entry ? 'Edit competition' : 'Register a competition'}</>} onClose={onClose} width={680} dismissOnBackdrop={false}>
      <form onSubmit={(event) => { event.preventDefault(); void save(false); }}>
        <Field id="cg-name" label="Competition name" value={form.name} onChange={set('name')} required maxLength={140} placeholder="e.g. Lagos State FA Cup" wide />
        <NameCheck kind="competition" name={form.name} exclude={entry ? String(entry.id) : ''} />
        <div class="form-row">
          <Field id="cg-category" label="Type" value={form.category} onChange={set('category')} maxLength={80} placeholder="League, cup, tournament…" />
          <Field id="cg-age" label="Age group" value={form.ageGroup} onChange={set('ageGroup')} maxLength={40} placeholder="Senior, U17…" />
          <Field id="cg-status" label="Status" value={form.status} onChange={set('status')} options={statuses.map((status) => ({ value: status, label: status }))} />
          <Field id="cg-organiser" label="Organiser" value={form.organiserName} onChange={set('organiserName')} maxLength={120} />
          <Field id="cg-country" label="Country" value={form.country} onChange={set('country')} maxLength={80} />
          <Field id="cg-state" label="State / region" value={form.state} onChange={set('state')} maxLength={80} />
          <Field id="cg-city" label="City / town" value={form.city} onChange={set('city')} maxLength={80} />
          <Field id="cg-start" label="Starts" type="date" value={form.startDate} onChange={set('startDate')} />
          <Field id="cg-end" label="Ends" type="date" value={form.endDate} onChange={set('endDate')} />
        </div>
        <Field id="cg-description" label="Description" value={form.description} onChange={set('description')} rows={3} maxLength={2000} wide />
        <div class="btn-row btn-row--end">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy || form.name.trim().length < 2}><Busy busy={busy} idle={entry ? 'Save changes' : 'Register competition'}>Saving…</Busy></button>
        </div>
      </form>
      {confirmSimilar ? <ConfirmDialog title="Is this a different competition?" message={confirmSimilar} confirmLabel="Yes, it is different — save" icon="fa-clone" busy={busy}
        onCancel={() => setConfirmSimilar('')} onConfirm={() => { setConfirmSimilar(''); void save(true); }} /> : null}
    </ModalDrawer>
  );
}

function LevelForm({ entry, tiers, onClose, onSaved }: { entry: Dict | null; tiers: string[]; onClose: () => void; onSaved: () => void }) {
  const { toast } = useAdmin();
  const [form, setForm] = useState({
    name: String(entry?.name ?? ''), uses: Array.isArray(entry?.applies_to) ? (entry?.applies_to as string[]).join(',') : 'player,club',
    pricing_level: String(entry?.pricing_level ?? ''), description: String(entry?.description ?? ''), order: entry ? String(entry.order ?? '') : '',
  });
  const [busy, setBusy] = useState(false);
  const [confirmSimilar, setConfirmSimilar] = useState<string>('');
  const set = (key: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  const save = async (confirmed: boolean) => {
    if (!form.pricing_level) { toast('Choose the pricing tier this level is charged at.', 'warning'); return; }
    setBusy(true);
    try {
      const payload = { name: form.name, applies_to: form.uses.split(','), pricing_level: form.pricing_level, description: form.description, order: form.order === '' ? undefined : Number(form.order), confirm_distinct: confirmed };
      if (entry) await catalogueApi.updateLevel(String(entry.id), payload); else await catalogueApi.createLevel(payload);
      toast(entry ? 'Level updated.' : `Level “${form.name.trim()}” created. It now appears in every level field.`, 'success');
      onSaved();
    } catch (error) {
      const detail = detailOf(error);
      if (detail.code === 'similar' && !confirmed) setConfirmSimilar(String(detail.message));
      else toast(messageOf(error), 'error', 9000);
    } finally { setBusy(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-layer-group" aria-hidden="true"></i> {entry ? 'Edit level' : 'Create a level'}</>} onClose={onClose} width={560} dismissOnBackdrop={false}>
      <form onSubmit={(event) => { event.preventDefault(); void save(false); }}>
        <Field id="lv-name" label="Level name" value={form.name} onChange={set('name')} required maxLength={60} placeholder="e.g. Grassroots" wide />
        <NameCheck kind="level" name={form.name} exclude={entry ? String(entry.id) : ''} />
        <div class="form-row">
          <Field id="lv-uses" label="Applies to" value={form.uses} onChange={set('uses')} options={USES} />
          <Field id="lv-tier" label="Pricing tier" value={form.pricing_level} onChange={set('pricing_level')} required
            options={[{ value: '', label: 'Choose a tier' }, ...tiers.map((tier) => ({ value: tier, label: human(tier) }))]}
            hint="Subscriptions, tokens and registration for this level use this tier's prices." />
          <Field id="lv-order" label="Position in lists" type="number" value={form.order} onChange={set('order')} min={0} step={1} hint="Lower numbers are listed first." />
        </div>
        <Field id="lv-description" label="Description" value={form.description} onChange={set('description')} rows={2} maxLength={300} wide hint="Shown under the level's name when someone chooses it." />
        <div class="btn-row btn-row--end">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" class="btn btn-primary" disabled={busy || form.name.trim().length < 2}><Busy busy={busy} idle={entry ? 'Save changes' : 'Create level'}>Saving…</Busy></button>
        </div>
      </form>
      {confirmSimilar ? <ConfirmDialog title="Is this a different level?" message={confirmSimilar} confirmLabel="Yes, it is different — save" icon="fa-clone" busy={busy}
        onCancel={() => setConfirmSimilar('')} onConfirm={() => { setConfirmSimilar(''); void save(true); }} /> : null}
    </ModalDrawer>
  );
}

export function CompetitionsCatalogue({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 300);
  const { data, loading, error, reload } = useLoad<Dict>((signal) => catalogueApi.competitions(term, signal), [term], active);
  const [editing, setEditing] = useState<Dict | null | 'new'>(null);
  const [removing, setRemoving] = useState<{ entry: Dict; force: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const rows: Dict[] = Array.isArray(data?.competitions) ? data.competitions : [];
  const statuses: string[] = Array.isArray(data?.statuses) ? data.statuses : [];

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await catalogueApi.deleteCompetition(String(removing.entry.id), removing.force);
      toast(`“${removing.entry.name}” deleted.`, 'success');
      setRemoving(null); reload();
    } catch (failure) {
      const detail = detailOf(failure);
      if (detail.code === 'in_use' && !removing.force) setRemoving({ entry: removing.entry, force: true, message: String(detail.message) });
      else { toast(messageOf(failure), 'error', 9000); setRemoving(null); }
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div class="toolbar">
        <input type="search" value={search} placeholder="Search by name or catalogue ID" aria-label="Search competitions" onInput={(event) => setSearch(event.currentTarget.value)} />
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setEditing('new')}><i class="fas fa-plus" aria-hidden="true"></i> Register competition</button>
      </div>
      <p class="info-note">Competitions registered here or by the Communications Officer are the only ones that can be chosen on matches and stats requests. Only an administrator can delete one.</p>
      <Live loading={loading} error={error} onRetry={reload} label="Loading competitions…" hasData={!!data}>
        {rows.length ? (
          <div class="table-scroll">
            <table class="ad-table">
              <caption class="sr-only">Registered competitions</caption>
              <thead><tr><th scope="col">Competition</th><th scope="col">Catalogue ID</th><th scope="col">Type</th><th scope="col">Where</th><th scope="col">Status</th><th scope="col">Registered by</th><th scope="col">Added</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.record_id}>
                    <td><strong>{row.name}</strong>{row.duplicate_of ? <><br /><small class="ad-muted">Older copy of {row.duplicate_of} — hidden from the lists</small></> : null}</td>
                    <td><CopyText value={String(row.canonical_id)} /></td>
                    <td>{[row.category, row.age_group].filter(Boolean).join(' · ') || '—'}</td>
                    <td>{row.place || '—'}</td>
                    <td>{row.status ? <StatusBadge value={row.status} /> : '—'}</td>
                    <td>{row.source === 'admin' ? 'Admin' : 'Communications Officer'}</td>
                    <td>{fmtDate(row.created_at)}</td>
                    <td><span class="btn-row">
                      <button type="button" class="btn btn-outline btn-sm" onClick={() => setEditing(row)} aria-label={`Edit ${row.name}`}><i class="fas fa-pen" aria-hidden="true"></i></button>
                      <button type="button" class="btn btn-danger btn-sm" onClick={() => setRemoving({ entry: row, force: false, message: `Delete “${row.name}”? It will no longer be selectable in any dashboard.` })} aria-label={`Delete ${row.name}`}><i class="fas fa-trash" aria-hidden="true"></i></button>
                    </span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon="fa-trophy" title={term ? `No competition matches “${term}”` : 'No competition has been registered yet'} hint={term ? undefined : 'Register the first one so it can be selected on matches and stats requests.'} />}
      </Live>
      {editing ? <CompetitionForm entry={editing === 'new' ? null : editing} statuses={statuses} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} /> : null}
      {removing ? <ConfirmDialog title={removing.force ? 'This competition is in use' : 'Delete competition'} message={removing.message} confirmLabel={removing.force ? 'Delete anyway' : 'Delete'} icon="fa-trash" danger busy={busy} onCancel={() => setRemoving(null)} onConfirm={() => void remove()} /> : null}
    </div>
  );
}

export function LevelsCatalogue({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const { data, loading, error, reload } = useLoad<Dict>((signal) => catalogueApi.levels(signal), [], active);
  const [editing, setEditing] = useState<Dict | null | 'new'>(null);
  const [removing, setRemoving] = useState<Dict | null>(null);
  const [busy, setBusy] = useState(false);
  const rows: Dict[] = Array.isArray(data?.levels) ? data.levels : [];
  const tiers: string[] = Array.isArray(data?.pricing_levels) ? data.pricing_levels : [];
  useEffect(() => { if (!active) { setEditing(null); setRemoving(null); } }, [active]);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await catalogueApi.deleteLevel(String(removing.id));
      toast(`Level “${removing.name}” deleted.`, 'success');
      reload();
    } catch (failure) { toast(messageOf(failure), 'error', 10000); } finally { setBusy(false); setRemoving(null); }
  };

  return (
    <div>
      <div class="toolbar">
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setEditing('new')}><i class="fas fa-plus" aria-hidden="true"></i> Create level</button>
      </div>
      <p class="info-note">These are the levels offered wherever a player or a club chooses a level: registration, officer registration, search filters and match categories. A level that players or clubs are registered at cannot be renamed or deleted.</p>
      <Live loading={loading} error={error} onRetry={reload} label="Loading levels…" hasData={!!data}>
        {rows.length ? (
          <div class="table-scroll">
            <table class="ad-table">
              <caption class="sr-only">Player and club levels</caption>
              <thead><tr><th scope="col">Level</th><th scope="col">Catalogue ID</th><th scope="col">Applies to</th><th scope="col">Pricing tier</th><th scope="col">Players</th><th scope="col">Clubs</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {rows.map((row) => {
                  const used = Number(row.usage?.players ?? 0) + Number(row.usage?.clubs ?? 0);
                  return (
                    <tr key={row.id}>
                      <td><strong>{row.name}</strong>{row.description ? <><br /><small class="ad-muted">{row.description}</small></> : null}</td>
                      <td><CopyText value={String(row.canonical_id)} /></td>
                      <td>{(row.applies_to as string[]).map((use) => `${human(use)}s`).join(' and ')}</td>
                      <td>{human(row.pricing_level)}</td>
                      <td>{Number(row.usage?.players ?? 0).toLocaleString()}</td>
                      <td>{Number(row.usage?.clubs ?? 0).toLocaleString()}</td>
                      <td><span class="btn-row">
                        <button type="button" class="btn btn-outline btn-sm" onClick={() => setEditing(row)} aria-label={`Edit ${row.name}`}><i class="fas fa-pen" aria-hidden="true"></i></button>
                        <button type="button" class="btn btn-danger btn-sm" disabled={used > 0} title={used > 0 ? 'In use: move its players and clubs to another level first' : undefined} onClick={() => setRemoving(row)} aria-label={`Delete ${row.name}`}><i class="fas fa-trash" aria-hidden="true"></i></button>
                      </span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon="fa-layer-group" title="No level has been created yet" hint="Create the levels players and clubs can be registered at." />}
      </Live>
      {editing ? <LevelForm entry={editing === 'new' ? null : editing} tiers={tiers} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} /> : null}
      {removing ? <ConfirmDialog title="Delete level" message={`Delete the level “${removing.name}”? It will no longer be offered anywhere.`} confirmLabel="Delete" icon="fa-trash" danger busy={busy} onCancel={() => setRemoving(null)} onConfirm={() => void remove()} /> : null}
    </div>
  );
}
