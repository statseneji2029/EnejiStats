/**
 * SocialTab — turn a managed player's recorded match into a share-ready image.
 * The card is drawn in the browser from GET /content-manager/players/{id}/stats;
 * nothing is uploaded, and only statistics that were actually recorded appear.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../api';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { fmtDate, lc, plural, titleCase } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import type { ManagedPlayer, PlayerStatsMatch } from '../types';
import { CARD_HEIGHT, CARD_WIDTH, canvasToBlob, cardFileName, downloadBlob, drawSocialCard } from './shared/socialCard';
import { matchFacts, matchLabel } from './shared/stats';

type Loaded = { status: 'loading' | 'ready' | 'error'; matches: PlayerStatsMatch[]; message?: string };

export default function SocialTab() {
  const { data, failed, reload, toast, goTab, socialTarget } = useDashboard();
  const { players } = data;
  const [playerId, setPlayerId] = useState('');
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading', matches: [] });
  const [matchIndex, setMatchIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [drawing, setDrawing] = useState(false);
  const [drawError, setDrawError] = useState('');
  const [bulk, setBulk] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const player = players.find((p) => p.player_id === playerId) || null;
  useEffect(() => { if (socialTarget && players.some((p) => p.player_id === socialTarget.playerId)) setPlayerId(socialTarget.playerId); }, [socialTarget?.nonce, players.length]);
  useEffect(() => { if (playerId && !players.some((p) => p.player_id === playerId)) setPlayerId(''); }, [players]);

  useEffect(() => {
    if (!playerId) return undefined;
    const controller = new AbortController();
    setLoaded({ status: 'loading', matches: [] }); setMatchIndex(0);
    cmApi.playerStats(playerId, 50, controller.signal)
      .then((r) => setLoaded({ status: 'ready', matches: Array.isArray(r?.matches) ? r.matches : [] }))
      .catch((error) => { if (!controller.signal.aborted) setLoaded({ status: 'error', matches: [], message: error instanceof ApiError ? error.message : 'The statistics could not be loaded.' }); });
    return () => controller.abort();
  }, [playerId, attempt]);

  const match = loaded.status === 'ready' ? loaded.matches[matchIndex] ?? null : null;

  // Redraw whenever the player or the chosen match changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !player || !match) return undefined;
    let live = true;
    setDrawing(true); setDrawError('');
    drawSocialCard(canvas, player, match)
      .catch((error) => { if (live) setDrawError(error instanceof Error ? error.message : 'The card could not be drawn.'); })
      .finally(() => { if (live) setDrawing(false); });
    return () => { live = false; };
  }, [player?.player_id, player?.photo_url, match]);

  const exportCard = useCallback(async (share: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas || !player || !match) return;
    try {
      const blob = await canvasToBlob(canvas);
      const filename = cardFileName(player, match);
      if (share && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          try { await navigator.share({ title: `${player.name} — EnejiStats`, text: `${player.name}: ${matchLabel(match)}`, files: [file] }); return; }
          catch (error) { if ((error as DOMException)?.name === 'AbortError') return; }
        }
      }
      downloadBlob(blob, filename);
      toast(share ? 'Sharing is not available in this browser, so the image was downloaded instead.' : 'Performance card downloaded.', 'success');
    } catch (error) { toast(error instanceof Error ? error.message : 'The image could not be created.', 'error'); }
  }, [player, match, toast]);

  /** One card per selected player, from that player's most recent recorded match. */
  const exportSelected = async () => {
    if (bulkBusy || !bulk.length) return;
    setBulkBusy(true);
    const scratch = document.createElement('canvas');
    let made = 0;
    const skipped: string[] = [];
    try {
      for (const id of bulk) {
        const target = players.find((p) => p.player_id === id);
        if (!target) continue;
        try {
          const r = await cmApi.playerStats(id, 5);
          const latest = Array.isArray(r?.matches) ? r.matches[0] : null;
          if (!latest) { skipped.push(target.name); continue; }
          await drawSocialCard(scratch, target, latest);
          downloadBlob(await canvasToBlob(scratch), cardFileName(target, latest));
          made += 1;
          await new Promise((resolve) => window.setTimeout(resolve, 250));   // browsers block rapid-fire downloads
        } catch { skipped.push(target.name); }
      }
      if (made) toast(`${plural(made, 'performance card')} downloaded.`, 'success');
      if (skipped.length) toast(`No card for ${skipped.join(', ')}: no recorded match statistics yet, or they could not be loaded.`, 'warning', 8000);
    } finally { setBulkBusy(false); }
  };

  const q = lc(search);
  const listed = useMemo(() => players.filter((p) => !q || [p.name, p.club_name, p.position].some((x) => lc(x).includes(q))), [players, q]);
  const toggleBulk = (p: ManagedPlayer) => setBulk((ids) => (ids.includes(p.player_id) ? ids.filter((id) => id !== p.player_id) : [...ids, p.player_id]));

  if (failed.includes('players') && !players.length) {
    return <div class="card"><EmptyState tone="error" icon="fa-cloud-bolt" title="Your players could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['players']); }} /></div>;
  }
  if (!players.length) {
    return (
      <div class="card">
        <div class="card-title"><span><i class="fas fa-share-nodes"></i> Social Studio</span></div>
        <EmptyState icon="fa-image" title="No managed players yet" hint="Performance cards are made from the recorded statistics of players in your portfolio.">
          <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('discover')}><i class="fas fa-compass" aria-hidden="true"></i> Find players</button>
        </EmptyState>
      </div>
    );
  }

  return (
    <div class="cm-social">
      <section class="card" aria-labelledby="cm-social-players">
        <div class="card-title"><span id="cm-social-players"><i class="fas fa-share-nodes"></i> Social Studio</span></div>
        <div class="mc-sub">Choose a player to build a 1080 × 1350 performance card from one of their recorded matches. Tick several players to download their latest cards together.</div>
        {players.length > 8 ? <input class="mc-search cm-pick-search" type="search" aria-label="Search your players" placeholder="Search your players…" value={search} onInput={(e) => setSearch(e.currentTarget.value)} /> : null}
        {bulk.length ? (
          <div class="cm-selection-bar" role="status">
            <span><strong>{plural(bulk.length, 'player')}</strong> ticked</span>
            <span class="row">
              <button type="button" class="btn btn-primary btn-sm" disabled={bulkBusy} onClick={() => { void exportSelected(); }}>
                {bulkBusy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Preparing…</> : <><i class="fas fa-images" aria-hidden="true"></i> Download latest cards</>}
              </button>
              <button type="button" class="btn btn-outline btn-sm" disabled={bulkBusy} onClick={() => setBulk([])}>Clear</button>
            </span>
          </div>
        ) : null}
        <ul class="cm-social-list">
          {listed.map((p) => (
            <li key={p.player_id} class={p.player_id === playerId ? 'is-active' : ''}>
              <input type="checkbox" checked={bulk.includes(p.player_id)} aria-label={`Include ${p.name} in the download`} onChange={() => toggleBulk(p)} />
              <button type="button" class="cm-social-list__pick" aria-pressed={p.player_id === playerId} onClick={() => setPlayerId(p.player_id)}>
                <Avatar name={p.name} src={p.photo_url} size={40} />
                <span><strong>{p.name}</strong><small>{[p.club_name || 'No registered club', p.position].filter(Boolean).join(' · ')}</small></span>
                <i class="fas fa-chevron-right" aria-hidden="true"></i>
              </button>
            </li>
          ))}
          {!listed.length ? <li class="fhint">No player matches “{search}”.</li> : null}
        </ul>
      </section>

      <section class="card" aria-labelledby="cm-social-preview">
        <div class="card-title"><span id="cm-social-preview"><i class="fas fa-image"></i> Card preview</span>{match ? <span class="pd-muted">1080 × 1350 PNG</span> : null}</div>
        {!player ? <EmptyState icon="fa-hand-pointer" title="Choose a player" hint="Their recorded matches load here so you can pick one for the card." /> : null}
        {player && loaded.status === 'loading' ? <EnejiLoader variant="inline" label={`Loading ${player.name}'s recorded matches…`} /> : null}
        {player && loaded.status === 'error' ? <EmptyState tone="error" icon="fa-cloud-bolt" title="The statistics could not be loaded" hint={loaded.message} onRetry={() => setAttempt((n) => n + 1)} /> : null}
        {player && loaded.status === 'ready' && !loaded.matches.length
          ? <EmptyState icon="fa-chart-simple" title={`No recorded match statistics for ${player.name} yet`} hint="A card can be made once a tracked match has been submitted by a data officer.">
              <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('matchcentre', 'player')}><i class="fas fa-chart-line" aria-hidden="true"></i> Request match statistics</button>
            </EmptyState> : null}
        {player && match ? (
          <>
            <div class="fg">
              <label class="fl" for="cm-social-match">Match</label>
              <select id="cm-social-match" class="fc" value={String(matchIndex)} onChange={(e) => setMatchIndex(Number(e.currentTarget.value))}>
                {loaded.matches.map((m, index) => <option key={m.submission_id || index} value={String(index)}>{fmtDate(matchFacts(m).date)} · {matchLabel(m)}{m.status ? ` · ${titleCase(m.status)}` : ''}</option>)}
              </select>
            </div>
            <div class="cm-card-frame" aria-busy={drawing}>
              <canvas ref={canvasRef} width={CARD_WIDTH} height={CARD_HEIGHT} role="img" aria-label={`Performance card for ${player.name}: ${matchLabel(match)}`}></canvas>
            </div>
            {drawError ? <div class="note note-red"><i class="fas fa-exclamation-circle" aria-hidden="true"></i> {drawError}</div> : null}
            <div class="btn-row" style="justify-content:center;margin-top:.9rem;">
              <button type="button" class="btn btn-primary" disabled={drawing || !!drawError} onClick={() => { void exportCard(false); }}><i class="fas fa-download" aria-hidden="true"></i> Download PNG</button>
              <button type="button" class="btn btn-outline" disabled={drawing || !!drawError} onClick={() => { void exportCard(true); }}><i class="fas fa-share-nodes" aria-hidden="true"></i> Share</button>
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
