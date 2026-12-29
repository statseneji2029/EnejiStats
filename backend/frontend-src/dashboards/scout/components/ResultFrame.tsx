/** ResultFrame — loading, error, empty and paging chrome around a grid of search results. */
import type { ComponentChildren } from 'preact';
import type { Page } from '../types';
import EmptyState from './EmptyState';
import EnejiLoader from './EnejiLoader';
import { Stale } from './ui';

export default function ResultFrame<T>({ result, noun, page, onPage, onRetry, onReset, filtered, children }: {
  result: { data: Page<T> | null; loading: boolean; error: string }; noun: string; page: number; onPage: (page: number) => void;
  onRetry: () => void; onReset: () => void; filtered: boolean; children: (rows: T[]) => ComponentChildren;
}) {
  const { data, loading, error } = result;
  if (!data) {
    return error
      ? <div class="card"><EmptyState tone="error" title={`${noun[0].toUpperCase()}${noun.slice(1)}s could not be loaded`} hint={error} onRetry={onRetry} /></div>
      : <EnejiLoader label={`Searching ${noun}s…`} />;
  }
  if (!data.rows.length) {
    return (
      <div class="card"><EmptyState icon="fa-magnifying-glass" title={`No ${noun} matches this search`} hint={filtered ? 'Widen or clear the filters.' : `No ${noun} is registered yet.`}>
        {filtered ? <button type="button" class="btn btn-outline btn-sm" style="margin-top:.6rem;" onClick={onReset}>Clear filters</button> : null}
      </EmptyState></div>
    );
  }
  return (
    <>
      {error ? <Stale error={error} onRetry={onRetry} /> : null}
      <div class="sc-result-bar" aria-live="polite">
        <span>{data.total.toLocaleString()} {noun}{data.total === 1 ? '' : 's'} found</span>
        {loading ? <span><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Updating…</span> : null}
      </div>
      <div class="sc-grid" aria-busy={loading}>{children(data.rows)}</div>
      {data.pages > 1 ? (
        <nav class="sc-pager" aria-label={`${noun} result pages`}>
          <button type="button" class="btn btn-outline btn-sm" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)}>Previous</button>
          <span>Page {page} of {data.pages}</span>
          <button type="button" class="btn btn-outline btn-sm" disabled={page >= data.pages || loading} onClick={() => onPage(page + 1)}>Next</button>
        </nav>
      ) : null}
    </>
  );
}
