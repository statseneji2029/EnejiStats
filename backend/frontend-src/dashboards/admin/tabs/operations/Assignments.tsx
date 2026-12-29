/** Assignments — the register of field assignments created from stats requests and Match Centre dispatches. */
import { useEffect, useState } from 'preact/hooks';
import { opsApi } from '../../api';
import DataTable from '../../components/DataTable';
import { Chips, CopyText, Live, Pager, RefreshButton, Section, StatusBadge } from '../../components/ui';
import { fmtDate, fmtDateTime, human, listOf, pick, toNumber } from '../../lib/format';
import { useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Filter = '' | 'assigned' | 'accepted' | 'in_progress' | 'pending_approval' | 'completed' | 'declined';
const PAGE_SIZE = 25;

export default function Assignments({ active }: { active: boolean }) {
  const { goTab } = useAdmin();
  const [status, setStatus] = useState<Filter>('');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [status]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await opsApi.assignments({ status, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['assignments']), total: toNumber(response.total) };
  }, [status, page], active);

  return (
    <Section title="Field assignments" icon="fa-list-check" note="Assignments are created when a stats request or a match is assigned. To assign new work, open Stats requests."
      actions={<><RefreshButton onClick={reload} busy={loading} /><button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('operations', 'stats')}><i class="fas fa-user-plus" aria-hidden="true"></i> Assign from stats requests</button></>}>
      <Chips<Filter> label="Assignment status" active={status} onChange={setStatus} items={[
        { id: '', label: 'All' }, { id: 'assigned', label: 'Assigned' }, { id: 'accepted', label: 'Accepted' }, { id: 'in_progress', label: 'In progress' },
        { id: 'pending_approval', label: 'Awaiting approval' }, { id: 'completed', label: 'Completed' }, { id: 'declined', label: 'Declined' },
      ]} />
      <Live loading={loading} error={error} onRetry={reload} label="Loading assignments…" hasData={!!data}>
        <DataTable<Dict> caption="Field assignments" tableClass="ad-table" rows={data?.rows ?? []} rowKey={(row, index) => String(pick(row, ['assignment_id', '_id'], index))}
          emptyIcon="fa-list-check" emptyTitle={status ? `No ${human(status).toLowerCase()} assignments` : 'No assignments yet'}
          columns={[
            { key: 'id', header: 'Assignment', render: (row) => <CopyText value={String(pick(row, ['assignment_id', '_id']))} label="Copy assignment ID" /> },
            { key: 'for', header: 'For', render: (row) => <><strong>{String(pick(row, ['player_name', 'club_name', 'entity_name'], '—'))}</strong><div class="ad-muted">{human(pick(row, ['entity_type', 'request_type', 'tracking_type']))}</div></> },
            { key: 'match', header: 'Match', render: (row) => <>{[row.home_team, row.away_team].filter(Boolean).join(' vs ') || '—'}<div class="ad-muted">{fmtDate(row.match_date)} {String(row.match_time || '').slice(0, 5)}</div></> },
            { key: 'dco', header: 'DCO', render: (row) => String(pick(row, ['assigned_dco_name', 'dco_name', 'assigned_dco_id', 'dco_id'], '—')) },
            { key: 'supervisor', header: 'Supervisor', render: (row) => String(pick(row, ['assigned_supervisor_name', 'supervisor_name', 'assigned_supervisor_id', 'supervisor_id'], '—')) },
            { key: 'created', className: 'nowrap', header: 'Assigned', render: (row) => fmtDateTime(pick(row, ['assigned_at', 'created_at'])) },
            { key: 'status', className: 'nowrap', header: 'Status', render: (row) => <StatusBadge value={row.status} /> },
          ]} />
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>
    </Section>
  );
}
