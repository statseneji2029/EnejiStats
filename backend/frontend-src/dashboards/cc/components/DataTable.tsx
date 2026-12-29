/**
 * DataTable — responsive table for dense records (transactions, stats
 * requests, contract history). Scrolls sideways on narrow screens, paginates
 * on the client and shows an honest empty state when there are no rows.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import EmptyState from './EmptyState';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T, index: number) => ComponentChildren;
  className?: string | ((row: T) => string);
  style?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string | number;
  caption: string;
  pageSize?: number;
  tableClass?: string;
  emptyIcon?: string;
  emptyTitle: string;
  emptyHint?: string;
  /** Changing this value sends the table back to page 1 (e.g. when filters change). */
  resetKey?: string | number;
}

export default function DataTable<T>({ columns, rows, rowKey, caption, pageSize = 0, tableClass = 'stats-table', emptyIcon, emptyTitle, emptyHint, resetKey }: DataTableProps<T>) {
  const [page, setPage] = useState(1);
  const pages = pageSize > 0 ? Math.max(1, Math.ceil(rows.length / pageSize)) : 1;
  useEffect(() => { setPage(1); }, [resetKey]);
  useEffect(() => { if (page > pages) setPage(pages); }, [page, pages]);

  if (!rows.length) return <EmptyState icon={emptyIcon} title={emptyTitle} hint={emptyHint} />;
  const start = pageSize > 0 ? (page - 1) * pageSize : 0;
  const visible = pageSize > 0 ? rows.slice(start, start + pageSize) : rows;

  return (
    <>
      <div class="table-scroll" tabIndex={0} role="region" aria-label={caption}>
        <table class={tableClass} style="width:100%;">
          <caption class="sr-only">{caption}</caption>
          <thead>
            <tr>{columns.map((column) => <th key={column.key} scope="col">{column.header}</th>)}</tr>
          </thead>
          <tbody>
            {visible.map((row, index) => (
              <tr key={rowKey(row, start + index)}>
                {columns.map((column) => (
                  <td key={column.key} class={typeof column.className === 'function' ? column.className(row) : column.className} style={column.style}>
                    {column.render(row, start + index)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <nav class="pagination" aria-label={`${caption} pages`}>
          <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Previous</button>
          <span aria-live="polite">Page {page} of {pages}</span>
          <button type="button" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page === pages}>Next</button>
        </nav>
      ) : null}
    </>
  );
}
