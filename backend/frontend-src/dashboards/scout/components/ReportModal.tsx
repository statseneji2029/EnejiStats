/**
 * ReportModal — write a scouting report about a player, a club, a comparison or the watchlist.
 * The server stores a snapshot of the subject with the report, so it stays accurate later.
 */
import { useEffect, useState } from 'preact/hooks';
import { isAbortError, reportApi, searchApi } from '../api';
import { errorText } from '../lib/format';
import { toClub, toPlayer, toSummary } from '../lib/normalize';
import { useDash } from '../state/useDash';
import { useScout } from '../state/useScout';
import type { Dict, ScoutClub, ScoutPlayer } from '../types';
import ModalDrawer from './ModalDrawer';
import { Avatar, BusyButton, Field } from './ui';

export type ReportType = 'player' | 'club' | 'player_comparison' | 'watchlist_summary';
export interface ReportPreset { type: ReportType; player?: ScoutPlayer; club?: ScoutClub; players?: ScoutPlayer[]; }

const TYPE_OPTIONS: { value: ReportType; label: string }[] = [
  { value: 'player', label: 'Player scouting report' }, { value: 'club', label: 'Club analysis' },
  { value: 'player_comparison', label: 'Player comparison' }, { value: 'watchlist_summary', label: 'Watchlist summary' },
];
const VERDICTS = ['Sign', 'Monitor closely', 'Keep on watchlist', 'Not suitable'];

/** Debounced search box that lists players or clubs to pick from. */
function SubjectPicker<T extends { id: string; name: string }>({ kind, selected, onSelect }: { kind: 'player' | 'club'; selected: T | null; onSelect: (item: T) => void }) {
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState<T[]>([]);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  useEffect(() => {
    if (term.trim().length < 2) { setRows([]); setState('idle'); return undefined; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState('loading');
      const request = kind === 'player' ? searchApi.players({ q: term.trim(), per_page: 12 }, controller.signal).then((data) => (data.players || []).map(toPlayer))
        : searchApi.clubs({ q: term.trim(), per_page: 12 }, controller.signal).then((data) => (data.clubs || []).map(toClub));
      request.then((list) => { setRows(list as unknown as T[]); setState('idle'); }).catch((error) => { if (!isAbortError(error)) setState('error'); });
    }, 350);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, kind]);
  return (
    <div class="form-group">
      <label for={`sc-pick-${kind}`}>{kind === 'player' ? 'Player' : 'Club'} <span class="sc-req" aria-hidden="true">*</span></label>
      <input id={`sc-pick-${kind}`} type="search" value={term} placeholder={selected ? selected.name : `Type a ${kind} name or ID`} autoComplete="off" onInput={(event) => setTerm(event.currentTarget.value)} />
      {selected ? <p class="sc-field__hint">Selected: <strong>{selected.name}</strong> <span class="sc-mono">({selected.id})</span></p> : null}
      {state === 'loading' ? <p class="sc-field__hint"><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Searching…</p> : null}
      {state === 'error' ? <p class="sc-field__error">The search could not be completed. Try again.</p> : null}
      {state === 'idle' && term.trim().length >= 2 && !rows.length ? <p class="sc-field__hint">No {kind} found for “{term.trim()}”.</p> : null}
      {rows.length ? (
        <div class="sc-picker" role="listbox" aria-label={`${kind} results`}>
          {rows.map((row) => (
            <button key={row.id} type="button" role="option" aria-selected={selected?.id === row.id} aria-pressed={selected?.id === row.id} onClick={() => { onSelect(row); setTerm(''); setRows([]); }}>
              <Avatar name={row.name} photo={(row as Dict).photo || (row as Dict).logo} size={30} square={kind === 'club'} />
              <span><strong>{row.name}</strong> <span class="sc-muted sc-mono">{row.id}</span></span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function ReportModal({ preset, onClose }: { preset?: ReportPreset; onClose: () => void }) {
  const { uid, toast, refresh, goTab } = useDash();
  const { compare, watchlist } = useScout();
  const [type, setType] = useState<ReportType>(preset?.type ?? 'player');
  const [player, setPlayer] = useState<ScoutPlayer | null>(preset?.player ?? null);
  const [club, setClub] = useState<ScoutClub | null>(preset?.club ?? null);
  const [title, setTitle] = useState('');
  const [rating, setRating] = useState(0);
  const [strengths, setStrengths] = useState('');
  const [weaknesses, setWeaknesses] = useState('');
  const [verdict, setVerdict] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const comparePlayers = preset?.players ?? compare;
  const watchCount = watchlist?.length ?? 0;
  const subjectError = type === 'player' && !player ? 'Choose the player this report is about.'
    : type === 'club' && !club ? 'Choose the club this report is about.'
      : type === 'player_comparison' && comparePlayers.length < 2 ? 'Select at least two players in the Compare tab first.'
        : type === 'watchlist_summary' && !watchCount ? 'Your watchlist is empty.' : '';
  const contentError = !strengths.trim() && !weaknesses.trim() && !notes.trim() ? 'Write at least one observation.' : '';
  const defaultTitle = type === 'player' ? `Scouting report — ${player?.name ?? ''}` : type === 'club' ? `Club analysis — ${club?.name ?? ''}`
    : type === 'player_comparison' ? `Comparison — ${comparePlayers.map((item) => item.name).join(' vs ')}` : `Watchlist summary (${watchCount} players)`;

  const save = async (event: Event) => {
    event.preventDefault();
    if (busy || subjectError || contentError) return;
    setBusy(true);
    setError('');
    try {
      // Statistics at the time of writing are stored with the report.
      const snapshots: Dict = {};
      if (type === 'player' && player) snapshots.stats = await searchApi.playerStats(player.id).then(toSummary).catch(() => null);
      if (type === 'club' && club) snapshots.stats = await searchApi.clubStats(club.id).then((data) => data.stats ?? null).catch(() => null);
      if (type === 'player_comparison') {
        snapshots.comparison = await Promise.all(comparePlayers.map((item) => searchApi.playerStats(item.id).then(toSummary).then((summary) => ({ player_id: item.id, name: item.name, ...summary })).catch(() => ({ player_id: item.id, name: item.name }))));
      }
      await reportApi.create(uid, {
        report_type: type, title: title.trim() || defaultTitle.trim(),
        player_id: type === 'player' ? player?.id : undefined, club_id: type === 'club' ? club?.id : undefined,
        compare_player_ids: type === 'player_comparison' ? comparePlayers.map((item) => item.id) : undefined,
        content: { rating: rating || null, strengths: strengths.trim(), weaknesses: weaknesses.trim(), recommendation: verdict, ...snapshots },
        notes: notes.trim() || undefined,
      });
      toast('Report saved.', 'success');
      refresh();
      onClose();
      goTab('reports');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-file-pen" aria-hidden="true"></i> New report</>} onClose={onClose} width={620} labelId="sc-report" dismissOnBackdrop={false}>
      <form onSubmit={save} noValidate>
        <Field label="Report type" value={type} onInput={(value) => setType(value as ReportType)} options={TYPE_OPTIONS} disabled={!!preset} />
        {type === 'player' ? (preset?.player ? <p class="info-note" style="margin-bottom:.75rem;">Player: <strong>{preset.player.name}</strong></p> : <SubjectPicker<ScoutPlayer> kind="player" selected={player} onSelect={setPlayer} />) : null}
        {type === 'club' ? (preset?.club ? <p class="info-note" style="margin-bottom:.75rem;">Club: <strong>{preset.club.name}</strong></p> : <SubjectPicker<ScoutClub> kind="club" selected={club} onSelect={setClub} />) : null}
        {type === 'player_comparison' ? <p class="info-note" style="margin-bottom:.75rem;">{comparePlayers.length ? <>Comparing: <strong>{comparePlayers.map((item) => item.name).join(', ')}</strong></> : 'No players selected for comparison yet.'}</p> : null}
        {type === 'watchlist_summary' ? <p class="info-note" style="margin-bottom:.75rem;">A snapshot of the <strong>{watchCount}</strong> player{watchCount === 1 ? '' : 's'} on your watchlist is stored with this report.</p> : null}
        <Field label="Title" value={title} onInput={setTitle} maxLength={160} placeholder={defaultTitle} />
        {type === 'player' || type === 'club' ? (
          <div class="form-group">
            <label id="sc-rating-label">Overall rating</label>
            <div class="sc-rating" role="group" aria-labelledby="sc-rating-label">
              {[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" aria-pressed={rating === value} aria-label={`${value} out of 5`} onClick={() => setRating(rating === value ? 0 : value)}>{value}</button>)}
            </div>
          </div>
        ) : null}
        <div class="form-row">
          <Field label="Strengths" value={strengths} onInput={setStrengths} rows={4} maxLength={2000} />
          <Field label="Areas to improve" value={weaknesses} onInput={setWeaknesses} rows={4} maxLength={2000} />
        </div>
        <Field label="Recommendation" value={verdict} onInput={setVerdict} options={[{ value: '', label: 'No recommendation' }, ...VERDICTS.map((value) => ({ value, label: value }))]} />
        <Field label="Assessment notes" value={notes} onInput={setNotes} rows={5} maxLength={6000} placeholder="Match context, tactical observations, character, next steps." />
        {error || subjectError || contentError ? <p class="sc-reason" role="alert">{error || subjectError || contentError}</p> : null}
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} disabled={!!subjectError || !!contentError} busyLabel="Saving…">Save report</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}
