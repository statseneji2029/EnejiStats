/** Background checks — DCO, scout and supervisor checks with their submitted details and a decision on each card. */
import { useEffect, useState } from 'preact/hooks';
import { usersApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import { Busy, Chips, Identity, KeyValues, Live, Pager, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { fmtDateTime, listOf, personName, pick, recordId, safeUrl, toNumber } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Filter = 'pending' | 'approved' | 'rejected' | '';
const PAGE_SIZE = 12;

export default function BackgroundChecks({ active }: { active: boolean }) {
  const { toast, refreshQueue } = useAdmin();
  const [status, setStatus] = useState<Filter>('pending');
  const [page, setPage] = useState(1);
  const [rejecting, setRejecting] = useState<Dict | null>(null);
  const { busy, run } = useAction(toast);
  useEffect(() => { setPage(1); }, [status]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await usersApi.backgroundChecks({ status, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['checks', 'background_checks']), total: toNumber(response.total) };
  }, [status, page], active);
  const after = () => { reload(); refreshQueue(); };
  const idOf = (row: Dict) => String(pick(row, ['user_id', 'dco_id', 'scout_id', 'supervisor_id'], recordId(row)));

  const approve = async (row: Dict) => {
    if (await run(`ok:${idOf(row)}`, () => usersApi.decideBackground(idOf(row), true), 'Background check approved. The user has been notified.')) after();
  };
  const reject = async (reason: string) => {
    if (!rejecting) return;
    if (await run('reject', () => usersApi.decideBackground(idOf(rejecting), false, reason), 'Background check rejected. The user has been notified.')) { setRejecting(null); after(); }
  };

  return (
    <Section title="Background checks" icon="fa-shield-halved" note="Field staff cannot take assignments until their check is approved." actions={<RefreshButton onClick={after} busy={loading} />}>
      <Chips<Filter> label="Check status" active={status} onChange={setStatus} items={[{ id: 'pending', label: 'Pending' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Rejected' }, { id: '', label: 'All' }]} />
      <Live loading={loading} error={error} onRetry={reload} label="Loading background checks…" hasData={!!data}>
        {data?.rows.length ? (
          <div class="card-grid">
            {data.rows.map((row) => {
              const state = String(row.bg_check_status || row.status || 'pending').toLowerCase();
              const docs = Object.entries(row).filter(([key, value]) => /(document|id_card|certificate|bg_check).*(url|file)|_url$/i.test(key) && safeUrl(value)).slice(0, 4);
              return (
                <article key={idOf(row)} class="item-card">
                  <header class="item-card__head">
                    <Identity name={personName(row, 'Unnamed')} sub={<span class="ad-mono">{idOf(row)}</span>} tone="gold" />
                    <span class="item-card__tags"><RoleBadge role={row.user_type || row.role} /><StatusBadge value={state} /></span>
                  </header>
                  <KeyValues items={[
                    ['Email', row.email], ['Phone', pick(row, ['phone', 'phone_number'])],
                    ['Location', [row.city || row.lga, row.state, row.country].filter(Boolean).join(', ')],
                    ['Submitted', fmtDateTime(pick(row, ['bg_check_submitted_at', 'submitted_at']))],
                    ['ID type', pick(row, ['id_type', 'bg_check_id_type'])], ['ID number', pick(row, ['id_number', 'bg_check_id_number', 'nin'])],
                    ['Decided', pick(row, ['bg_check_approved_at', 'bg_check_rejected_at']) ? fmtDateTime(pick(row, ['bg_check_approved_at', 'bg_check_rejected_at'])) : ''],
                    ['Rejection reason', state === 'rejected' ? row.bg_check_reject_reason : ''],
                  ]} />
                  {docs.length ? <div class="item-card__links">{docs.map(([key, url]) => <a key={key} href={safeUrl(url)} target="_blank" rel="noopener noreferrer"><i class="fas fa-file-lines" aria-hidden="true"></i> {key.replace(/_url$|_/g, ' ').trim()}</a>)}</div> : null}
                  {state === 'pending' ? (
                    <footer class="item-card__actions">
                      <button type="button" class="btn btn-success btn-sm" disabled={!!busy} onClick={() => approve(row)}><Busy busy={busy === `ok:${idOf(row)}`} idle={<><i class="fas fa-check" aria-hidden="true"></i> Approve</>} /></button>
                      <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setRejecting(row)}><i class="fas fa-xmark" aria-hidden="true"></i> Reject</button>
                    </footer>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : <EmptyState icon="fa-shield-halved" title={status ? `No ${status} background checks` : 'No background checks yet'} />}
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>
      {rejecting ? (
        <ConfirmDialog title="Reject background check" icon="fa-shield-halved" danger message={`${personName(rejecting)} will be notified with the reason you give.`}
          confirmLabel="Reject check" reasonLabel="Reason shown to the user" reasonRequired busy={busy === 'reject'} onConfirm={reject} onCancel={() => setRejecting(null)} />
      ) : null}
    </Section>
  );
}
