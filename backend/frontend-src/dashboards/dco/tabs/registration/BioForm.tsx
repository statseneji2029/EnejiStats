/**
 * Bio & achievements update for a registered player or club.
 *
 * GET  /api/dco/bio-update/quote — the token price for that level, the officer's balance and what is saved today.
 * POST /api/dco/update-bio       — charges the officer once, then saves; an unchanged form is refused without a charge.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isAbortError, registrationApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import { errorText, text, uid as newId } from '../../lib/format';
import { useDco } from '../../state/useDco';
import type { BioAchievement, BioQuote, Dict } from '../../types';
import { DirectorySearch, Field } from './fields';

type Kind = 'player' | 'club';
const COPY: Record<Kind, { title: string; icon: string; noun: string; search: string; bio: string; categories: string[] }> = {
  player: { title: "Update a Player's Bio", icon: 'fa-user-pen', noun: 'player', search: 'Search by name, email or player ID…', bio: 'Playing background, strengths and career so far.', categories: ['Award', 'Trophy', 'Call-up', 'Milestone', 'Achievement'] },
  club: { title: "Update a Club's Bio", icon: 'fa-shield-halved', noun: 'club', search: 'Search by club name, email or club ID…', bio: 'History, identity and ambitions of the club.', categories: ['Trophy', 'Promotion', 'Award', 'Milestone', 'Achievement'] },
};
const blankRow = (category: string): BioAchievement => ({ title: '', year: '', category, organizer: '' });
const tidy = (rows: BioAchievement[]): BioAchievement[] => rows.map((row) => ({ ...row, title: row.title.replace(/\s+/g, ' ').trim(), year: row.year.trim(), organizer: row.organizer.trim() })).filter((row) => row.title);
const signature = (bio: string, rows: BioAchievement[]): string => JSON.stringify([bio.replace(/\s+/g, ' ').trim(), tidy(rows).map((r) => [r.title.toLowerCase(), r.year, r.category, r.organizer])]);

export default function BioForm({ kind }: { kind: Kind }) {
  const { toast, reload } = useDco();
  const copy = COPY[kind];
  const [target, setTarget] = useState<Dict | null>(null);
  const [quote, setQuote] = useState<BioQuote | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [bio, setBio] = useState('');
  const [rows, setRows] = useState<BioAchievement[]>([]);
  const [errors, setErrors] = useState<Dict>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const saveKey = useRef(newId());
  const targetId = target ? text(target[`${kind}_id`] || target.id || target._id) : '';

  // What is saved today, and the price for this player's or club's level.
  useEffect(() => {
    setQuote(null); setQuoteError(''); setErrors({});
    if (!targetId) { setBio(''); setRows([]); return undefined; }
    const controller = new AbortController();
    registrationApi.bioQuote(kind, targetId, controller.signal)
      .then((result) => { setQuote(result); setBio(result.bio || ''); setRows((result.achievements ?? []).map((a) => ({ id: a.id, title: text(a.title), year: text(a.year), category: text(a.category) || copy.categories[0], organizer: text(a.organizer) }))); })
      .catch((failure) => { if (!isAbortError(failure)) setQuoteError(errorText(failure, 'The current bio and price could not be loaded.')); });
    return () => controller.abort();
  }, [kind, targetId, attempt]);

  const limits = quote?.limits ?? { bio_min: 20, bio_max: 1500, achievements_max: 30, achievement_title_max: 160 };
  const changed = useMemo(() => !!quote && signature(bio, rows) !== signature(quote.bio || '', quote.achievements ?? []), [quote, bio, rows]);
  const thisYear = new Date().getFullYear();
  const patchRow = (index: number, change: Partial<BioAchievement>) => setRows((list) => list.map((row, i) => (i === index ? { ...row, ...change } : row)));

  const validate = (): Dict => {
    const e: Dict = {};
    const length = bio.replace(/\s+/g, ' ').trim().length;
    if (length < limits.bio_min) e.bio = `Write at least ${limits.bio_min} characters.`;
    rows.forEach((row, index) => {
      const hasDetail = row.year.trim() || row.organizer.trim();
      if (!row.title.trim() && hasDetail) e[`row-${index}`] = 'Enter the achievement, or remove this row.';
      else if (row.year.trim() && (!/^\d{4}$/.test(row.year.trim()) || Number(row.year) < 1900 || Number(row.year) > thisYear)) e[`row-${index}`] = `Enter a year between 1900 and ${thisYear}.`;
    });
    const titles = tidy(rows).map((row) => `${row.title.toLowerCase()}|${row.year}`);
    if (new Set(titles).size !== titles.length) e.rows = 'The same achievement is listed twice.';
    return e;
  };
  const review = (event: Event) => {
    event.preventDefault();
    if (busy || !quote) return;
    const problems = validate();
    setErrors(problems);
    if (Object.keys(problems).length) { toast('Please correct the highlighted fields.', 'warning'); return; }
    if (!changed) { toast('Nothing has changed, so there is nothing to save.', 'info'); return; }
    if (!quote.sufficient && quote.cost > 0) { toast(`You need ${quote.cost} token${quote.cost === 1 ? '' : 's'} for this update. Your balance is ${quote.balance}.`, 'warning', 7000); return; }
    setConfirming(true);
  };
  const save = async () => {
    if (busy || !quote) return;
    setBusy(true);
    try {
      const result = await registrationApi.updateBio(kind, targetId, bio.replace(/\s+/g, ' ').trim(), tidy(rows), saveKey.current);
      const charged = Number(result.tokens_charged ?? quote.cost) || 0;
      toast(`${quote.name || text(target?.name)}'s bio was updated${charged ? ` · ${charged} token${charged === 1 ? '' : 's'} used` : ''}.`, 'success', 6000);
      saveKey.current = newId();
      setConfirming(false);
      setTarget(null);
      void reload(['metrics']);
    } catch (error) {
      setConfirming(false);
      toast(errorText(error, 'The bio could not be updated. No token was used.'), 'error', 9000);
      setAttempt((n) => n + 1);   // the balance or the saved bio may have changed
    } finally { setBusy(false); }
  };

  return (
    <form class="card rg-form" onSubmit={review} noValidate>
      <div class="card-title"><i class={`fas ${copy.icon}`} aria-hidden="true"></i> {copy.title}</div>
      <DirectorySearch id={`rb-${kind}`} label={kind === 'player' ? 'Player' : 'Club'} required placeholder={copy.search} selected={target} onSelect={setTarget}
        search={(q, signal) => registrationApi.searchBioTargets(kind, q, signal).then((r) => r.results ?? [])}
        describe={(item) => ({ title: text(item.name) || text(item.email), detail: [text(item[`${kind}_id`] || item.id), text(item.category), kind === 'player' ? text(item.position) : text((item.data as Dict)?.city), text((item.data as Dict)?.club)].filter(Boolean).join(' · ') })} />

      {!target ? <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Choose the {copy.noun} to see their current bio, achievements and the token price for the update.</p> : null}
      {target && quoteError ? <div class="rg-quote rg-quote--error" role="alert"><span><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> {quoteError}</span><button type="button" class="btn btn-sm btn-outline" onClick={() => setAttempt((n) => n + 1)}>Try again</button></div> : null}
      {target && !quote && !quoteError ? <p class="dc-muted" role="status"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Loading the current bio and price…</p> : null}

      {quote ? (
        <>
          <div class={`rg-quote ${quote.sufficient || !quote.cost ? '' : 'rg-quote--short'}`} role="status">
            <div><span class="rg-quote__k">Price{quote.level ? ` · ${quote.level}` : ''}</span><strong>{quote.cost ? `${quote.cost} token${quote.cost === 1 ? '' : 's'}` : 'Free'}</strong></div>
            <div><span class="rg-quote__k">Your balance</span><strong>{quote.balance}</strong></div>
            <div><span class="rg-quote__k">After this update</span><strong>{quote.sufficient || !quote.cost ? quote.balance - quote.cost : '—'}</strong></div>
            {!quote.sufficient && quote.cost ? <p class="rg-quote__note"><i class="fas fa-coins" aria-hidden="true"></i> Not enough tokens. Buy tokens under Finance, then come back to this form.</p> : null}
          </div>

          <Field id={`rb-bio-${kind}`} label="Biography" required error={errors.bio} hint={`${bio.length}/${limits.bio_max} · ${copy.bio}`}>
            <textarea id={`rb-bio-${kind}`} rows={6} maxLength={limits.bio_max} value={bio} onInput={(event) => setBio(event.currentTarget.value)}></textarea>
          </Field>

          <fieldset class="rg-achievements">
            <legend>Achievements <span class="dc-muted">({tidy(rows).length} of {limits.achievements_max})</span></legend>
            {rows.length === 0 ? <p class="dc-muted">No achievements recorded yet.</p> : null}
            {rows.map((row, index) => (
              <div key={index} class={`rg-achievement ${errors[`row-${index}`] ? 'has-error' : ''}`}>
                <div class="rg-achievement__grid">
                  <label><span>Achievement</span><input value={row.title} maxLength={limits.achievement_title_max} placeholder={kind === 'player' ? 'e.g. Top scorer, State League' : 'e.g. State League champions'} onInput={(event) => patchRow(index, { title: event.currentTarget.value })} /></label>
                  <label><span>Year</span><input value={row.year} inputMode="numeric" maxLength={4} placeholder={String(thisYear)} onInput={(event) => patchRow(index, { year: event.currentTarget.value.replace(/\D/g, '') })} /></label>
                  <label><span>Type</span><select class="dc-select" value={row.category} onChange={(event) => patchRow(index, { category: event.currentTarget.value })}>{[...new Set([...copy.categories, row.category])].filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
                  <label><span>Awarded by</span><input value={row.organizer} maxLength={120} placeholder="Organiser or competition" onInput={(event) => patchRow(index, { organizer: event.currentTarget.value })} /></label>
                </div>
                <button type="button" class="btn btn-sm btn-outline rg-achievement__remove" aria-label={`Remove achievement ${index + 1}`} onClick={() => setRows((list) => list.filter((_, i) => i !== index))}><i class="fas fa-trash" aria-hidden="true"></i></button>
                {errors[`row-${index}`] ? <div class="rg-error" role="alert">{errors[`row-${index}`]}</div> : null}
              </div>
            ))}
            {errors.rows ? <div class="rg-error" role="alert">{errors.rows}</div> : null}
            <button type="button" class="btn btn-sm btn-outline" disabled={rows.length >= limits.achievements_max} onClick={() => setRows((list) => [...list, blankRow(copy.categories[0])])}><i class="fas fa-plus" aria-hidden="true"></i> Add achievement</button>
          </fieldset>

          <div class="btn-row">
            <button type="button" class="btn btn-outline" disabled={busy} onClick={() => setTarget(null)}>Cancel</button>
            <button type="submit" class="btn btn-primary" disabled={busy || !changed}>{changed ? <><i class="fas fa-floppy-disk" aria-hidden="true"></i> Review and save</> : 'No changes to save'}</button>
          </div>
        </>
      ) : null}

      {confirming && quote ? (
        <ConfirmDialog title={`Save ${quote.name || `this ${copy.noun}`}'s bio?`} confirmLabel={quote.cost ? `Save · use ${quote.cost} token${quote.cost === 1 ? '' : 's'}` : 'Save'} busy={busy}
          message={`${quote.cost ? `${quote.cost} token${quote.cost === 1 ? '' : 's'} will be taken from your balance of ${quote.balance}.` : 'This update is free.'} The bio and ${tidy(rows).length} achievement${tidy(rows).length === 1 ? '' : 's'} will replace what is shown on the ${copy.noun}'s profile.`}
          onConfirm={() => { void save(); }} onCancel={() => { if (!busy) setConfirming(false); }} />
      ) : null}
    </form>
  );
}
