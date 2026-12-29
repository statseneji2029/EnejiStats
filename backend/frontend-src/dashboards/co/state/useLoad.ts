/** useLoad — abortable live data for one tab: loading, error and reload, never placeholder data. */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError } from '../api';
import { errorText } from '../lib/format';
import { sameData, useLiveRefresh } from '../lib/live';

export interface Loaded<T> { data: T | null; loading: boolean; error: string; reload: () => void; }

export function useLoad<T>(loader: (signal: AbortSignal) => Promise<T>, deps: unknown[], enabled = true): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string }>({ data: null, loading: enabled, error: '' });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(loader);
  latest.current = loader;
  /** Set by a live update: reload behind what is on screen, without a spinner. */
  const quiet = useRef(false);
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    const background = quiet.current;
    quiet.current = false;
    if (!background) setState((current) => ({ ...current, loading: true, error: '' }));
    latest.current(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        // Nothing new: keep the same object, so forms filled from it are not reset.
        setState((current) => (background && sameData(current.data, data)
          ? (current.loading || current.error ? { ...current, loading: false, error: '' } : current)
          : { data, loading: false, error: '' }));
      })
      .catch((error) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        // A background reload that fails leaves the screen as it was.
        if (background) setState((current) => (current.loading ? { ...current, loading: false, error: current.data ? '' : errorText(error) } : current));
        else setState((current) => ({ ...current, loading: false, error: errorText(error) }));
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt, enabled]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  // The server says something changed: reload quietly (waits while the person is typing).
  useLiveRefresh(() => { quiet.current = true; setAttempt((n) => n + 1); }, { enabled, minGapMs: 2000 });
  return { ...state, reload };
}
