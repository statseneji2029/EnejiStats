/** useLoad — abortable live data for one tab: loading, error and reload, never placeholder data. */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError } from '../api';
import { errorText } from '../lib/format';

export interface Loaded<T> { data: T | null; loading: boolean; error: string; reload: () => void; }

export function useLoad<T>(loader: (signal: AbortSignal) => Promise<T>, deps: unknown[], enabled = true): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string }>({ data: null, loading: enabled, error: '' });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(loader);
  latest.current = loader;
  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    latest.current(controller.signal)
      .then((data) => { if (!controller.signal.aborted) setState({ data, loading: false, error: '' }); })
      .catch((error) => { if (!controller.signal.aborted && !isAbortError(error)) setState((current) => ({ ...current, loading: false, error: errorText(error) })); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt, enabled]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
