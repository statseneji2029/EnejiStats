/** useSearch — paginated, abortable server search with a debounced text box and explicit filters. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { isAbortError } from '../api';
import { errorText } from '../lib/format';
import type { Page } from '../types';

export function useSearch<F extends { q: string }, T>(empty: F, run: (filters: F, page: number, signal: AbortSignal) => Promise<Page<T>>, active: boolean) {
  const [filters, setFilters] = useState<F>(empty);
  const [applied, setApplied] = useState<F>(empty);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ data: Page<T> | null; loading: boolean; error: string }>({ data: null, loading: false, error: '' });
  const runner = useRef(run);
  runner.current = run;
  const timer = useRef(0);

  useEffect(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { setApplied((current) => (current.q === filters.q ? current : { ...current, q: filters.q })); setPage(1); }, 400);
    return () => window.clearTimeout(timer.current);
  }, [filters.q]);

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    setResult((current) => ({ ...current, loading: true, error: '' }));
    runner.current(applied, page, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ data, loading: false, error: '' }); })
      .catch((error) => { if (!controller.signal.aborted && !isAbortError(error)) setResult((current) => ({ ...current, loading: false, error: errorText(error) })); });
    return () => controller.abort();
  }, [applied, page, active, attempt]);

  const set = <K extends keyof F>(key: K) => (value: F[K]) => setFilters((current) => ({ ...current, [key]: value }));
  const apply = (event?: Event) => { event?.preventDefault(); setApplied(filters); setPage(1); };
  const reset = () => { setFilters(empty); setApplied(empty); setPage(1); };
  const activeCount = (Object.keys(empty) as (keyof F)[]).filter((key) => key !== 'q' && applied[key] !== empty[key]).length;
  return { filters, setFilters, applied, set, apply, reset, page, setPage, result, retry: () => setAttempt((n) => n + 1), activeCount };
}
