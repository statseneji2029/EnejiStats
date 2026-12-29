/** Scout workspace shared by the tabs: the watchlist (kept on the server) and the comparison tray (this session). */
import { createContext } from 'preact';
import { useCallback, useContext, useEffect, useMemo, useState } from 'preact/hooks';
import { isAbortError, watchApi } from '../api';
import { errorText } from '../lib/format';
import { toWatch } from '../lib/normalize';
import type { ScoutPlayer, ToastFn, WatchEntry } from '../types';

export const COMPARE_LIMIT = 4;

export interface ScoutWorkspace {
  watchlist: WatchEntry[] | null;
  watchError: string;
  reloadWatchlist: () => void;
  isWatched: (playerId: string) => boolean;
  toggleWatch: (player: ScoutPlayer) => Promise<void>;
  watchBusy: string;
  compare: ScoutPlayer[];
  inCompare: (playerId: string) => boolean;
  toggleCompare: (player: ScoutPlayer) => void;
  clearCompare: () => void;
}

export const ScoutContext = createContext<ScoutWorkspace | null>(null);
export function useScout(): ScoutWorkspace {
  const value = useContext(ScoutContext);
  if (!value) throw new Error('ScoutContext is missing');
  return value;
}

export function useScoutWorkspace(uid: string, toast: ToastFn, version: number): ScoutWorkspace {
  const [watchlist, setWatchlist] = useState<WatchEntry[] | null>(null);
  const [watchError, setWatchError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [watchBusy, setWatchBusy] = useState('');
  const [compare, setCompare] = useState<ScoutPlayer[]>([]);

  useEffect(() => {
    if (!uid) return undefined;
    const controller = new AbortController();
    watchApi.list(uid, controller.signal)
      .then((data) => { setWatchlist((data.watchlist || []).map(toWatch).filter((entry): entry is WatchEntry => !!entry)); setWatchError(''); })
      .catch((error) => { if (!isAbortError(error)) setWatchError(errorText(error)); });
    return () => controller.abort();
  }, [uid, attempt, version]);

  const ids = useMemo(() => new Set((watchlist ?? []).map((entry) => entry.player.id)), [watchlist]);
  const isWatched = useCallback((playerId: string) => ids.has(playerId), [ids]);

  const toggleWatch = useCallback(async (player: ScoutPlayer) => {
    if (watchBusy) return;
    setWatchBusy(player.id);
    const watched = ids.has(player.id);
    try {
      if (watched) {
        await watchApi.remove(uid, player.id);
        setWatchlist((current) => (current ?? []).filter((entry) => entry.player.id !== player.id));
        toast(`${player.name} removed from your watchlist.`, 'info');
      } else {
        const result = await watchApi.add(uid, player.id);
        setWatchlist((current) => [{ entryId: String(result.entry_id || ''), addedAt: new Date().toISOString(), player }, ...(current ?? []).filter((entry) => entry.player.id !== player.id)]);
        toast(`${player.name} added to your watchlist.`, 'success');
      }
    } catch (error) {
      toast(errorText(error), 'error');
    } finally {
      setWatchBusy('');
    }
  }, [ids, toast, uid, watchBusy]);

  const inCompare = useCallback((playerId: string) => compare.some((player) => player.id === playerId), [compare]);
  const toggleCompare = useCallback((player: ScoutPlayer) => {
    setCompare((current) => {
      if (current.some((item) => item.id === player.id)) return current.filter((item) => item.id !== player.id);
      if (current.length >= COMPARE_LIMIT) { toast(`You can compare up to ${COMPARE_LIMIT} players at a time.`, 'warning'); return current; }
      return [...current, player];
    });
  }, [toast]);
  const clearCompare = useCallback(() => setCompare([]), []);

  return useMemo(() => ({
    watchlist, watchError, reloadWatchlist: () => setAttempt((n) => n + 1), isWatched, toggleWatch, watchBusy, compare, inCompare, toggleCompare, clearCompare,
  }), [watchlist, watchError, isWatched, toggleWatch, watchBusy, compare, inCompare, toggleCompare, clearCompare]);
}
