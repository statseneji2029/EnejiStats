/** Every piece of supervised work in one list, with the actions that are still possible on each. */
import { useState } from 'preact/hooks';
import { operationsApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable, { type Column } from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import ModalDrawer from '../../components/ModalDrawer';
import { SectionHead, STATUS, Stale, StatusChip } from '../../components/Shared';
import { errorText, fixtureName, formatDate, formatDateTime, formatTime, place, titleCase } from '../../lib/format';
import { useLoad } from '../../state/useLoad';
import { useSupervisor } from '../../state/useSupervisor';
import type { WorkRow, WorkStatus } from '../../types';

type Action = { kind: 'withdraw' | 'delete' | 'send'; row: WorkRow };

function Details({ row, onClose }: { row: WorkRow; onClose: () => void }) {
  const lines: [string, string][] = [
    ['Reference', row.reference || row.assignment_id],
    ['Fixture', fixtureName(row)],
    ['Kickoff', `${formatDate(row.match_date)} ${formatTime(row.match_time)} (${row.match_timezone})`],
    ['Competition', row.competition],
    ['Venue', place(row.venue, row.venue_address)],
    ['Area', place(row.venue_city, row.venue_lga, row.venue_state, row.venue_country)],
    ['Venue type', titleCase(row.venue_type)],
    ['Capacity', row.venue_capacity],
    ['Covering', row.kind === 'player' ? row.player_name : 'Whole match (team statistics)'],
    ['Shirt and position', [row.jersey_number ? `#${row.jersey_number}` : '', row.position].filter(Boolean).join(' · ')],
    ['Player level', titleCase(row.player_level)],
    ['Club', place(row.club_name, row.club_role ? titleCase(row.club_role) : '')],
    ['Jersey colour', row.jersey_color],
    ['Tracking', titleCase(row.tracking_type)],
    ['Heat map', row.heatmap ? 'Requested' : ''],
    ['Officer', row.dco_name],
    ['Requested by', place(row.requested_by, titleCase(row.requested_by_type))],
    ['Contact phone', row.contact_phone],
    ['Notes', row.notes],
    ['Assigned', row.assigned_at ? formatDateTime(row.assigned_at) : ''],
    ['Accepted', row.accepted_at ? formatDateTime(row.accepted_at) : ''],
    ['Submitted', row.submitted_at ? formatDateTime(row.submitted_at) : ''],
    ['Score', row.home_score !== null && row.home_score !== undefined ? `${row.home_score} – ${row.away_score ?? 0}` : ''],
    ['Decline reason', row.decline_reason],
    ['Reason not tracked', row.not_tracked_reason],
  ];
  return (
    <ModalDrawer title="Assignment details" onClose={onClose} width={620}>
      <p><StatusChip status={row.status} /></p>
      <dl class="kv-grid sv-kv">
        {lines.filter(([, value]) => value).map(([label, value]) => (
          <><dt class="kv-k">{label}</dt><dd class="kv-v">{value}</dd></>
        ))}
      </dl>
    </ModalDrawer>
  );
}

export default function AllAssignments({ active, initialStatus, onOpenMatch }: { active: boolean; initialStatus: string; onOpenMatch: (id: string) => void }) {
  const { uid, versions, refresh, toast, goTab } = useSupervisor();
  const list = useLoad((signal) => operationsApi.assignments(uid, signal), [uid, versions.assignments, versions.matches], active);
  const [status, setStatus] = useState(initialStatus);
  const [query, setQuery] = useState('');
  const [viewing, setViewing] = useState<string>('');
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  if (!list.data) {
    if (list.error) return <div class="card"><EmptyState tone="error" title="Assignments could not be loaded" hint={list.error} onRetry={list.reload} /></div>;
    return <EnejiLoader label="Loading assignments…" />;
  }
  const needle = query.trim().toLowerCase();
  const rows = list.data.filter((row) => (!status || row.status === status)
    && (!needle || [fixtureName(row), row.dco_name, row.player_name, row.club_name, row.venue, row.reference, row.assignment_id].join(' ').toLowerCase().includes(needle)));
  const present = Array.from(new Set(list.data.map((row) => row.status)));
  const viewed = list.data.find((row) => row.key === viewing) ?? null;

  const run = async () => {
    if (!action) return;
    setBusy(true);
    try {
      if (action.kind === 'withdraw') await operationsApi.withdraw(uid, action.row.assignment_id);
      else if (action.kind === 'send') await operationsApi.sendOld(uid, action.row.assignment_id);
      else await operationsApi.deleteOld(uid, action.row.assignment_id);
      toast(action.kind === 'withdraw' ? 'Assignment withdrawn' : action.kind === 'send' ? 'Sent to the officer' : 'Record deleted', 'success');
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setBusy(false);
      setAction(null);
      list.reload();
      refresh(['monitoring']);
    }
  };

  const columns: Column<WorkRow>[] = [
    { key: 'match', header: 'Match', render: (r) => <><strong>{fixtureName(r)}</strong><div class="sv-muted">{formatDate(r.match_date)} · {formatTime(r.match_time)}{r.venue ? ` · ${r.venue}` : ''}</div></> },
    { key: 'what', header: 'Covering', render: (r) => <>{r.kind === 'player' ? r.player_name || 'Player' : 'Whole match'}<div class="sv-muted">{[r.position, r.club_name].filter(Boolean).join(' · ')}</div></> },
    { key: 'officer', header: 'Officer', render: (r) => r.dco_name || <span class="sv-muted">None yet</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusChip status={r.status} /> },
    {
      key: 'actions', header: 'Actions', render: (r) => (
        <span class="sv-actions">
          <button type="button" class="btn btn-outline btn-sm" onClick={() => setViewing(r.key)}>Details</button>
          {r.status === 'awaiting_officer' && r.match_id ? <button type="button" class="btn btn-primary btn-sm" onClick={() => onOpenMatch(r.match_id)}>Assign</button> : null}
          {r.status !== 'awaiting_officer' && r.match_id ? <button type="button" class="btn btn-ghost btn-sm" onClick={() => onOpenMatch(r.match_id)}>Match</button> : null}
          {r.status === 'pending_approval' ? <button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('review', 'pending')}>Review</button> : null}
          {r.can_withdraw ? <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setAction({ kind: 'withdraw', row: r })}>Withdraw</button> : null}
          {r.can_send ? <button type="button" class="btn btn-primary btn-sm" onClick={() => setAction({ kind: 'send', row: r })}>Send to officer</button> : null}
          {r.source === 'legacy' && r.status !== 'completed' ? <button type="button" class="btn btn-danger btn-sm" onClick={() => setAction({ kind: 'delete', row: r })}>Delete</button> : null}
        </span>
      ),
    },
  ];

  return (
    <>
      {list.error ? <Stale error={list.error} onRetry={list.reload} /> : null}
      <div class="card">
        <SectionHead icon="fa-clipboard-list" title="All assignments" note={`${rows.length} of ${list.data.length}`} />
        <div class="sv-filters">
          <input type="search" placeholder="Search match, officer, player, venue or reference" aria-label="Search assignments" value={query} onInput={(e) => setQuery((e.target as HTMLInputElement).value)} />
          <select class="sv-select" aria-label="Filter by status" value={status} onChange={(e) => setStatus((e.target as HTMLSelectElement).value)}>
            <option value="">All statuses</option>
            {(Object.keys(STATUS) as WorkStatus[]).filter((s) => present.includes(s) || s === status).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </select>
        </div>
        <DataTable<WorkRow> columns={columns} rows={rows} rowKey={(r) => r.key} caption="Assignments" pageSize={15} tableClass="sv-table"
          resetKey={`${status}|${needle}`} emptyIcon="fa-clipboard" emptyTitle={list.data.length ? 'Nothing matches this filter' : 'No assignments yet'}
          emptyHint={list.data.length ? undefined : 'Assign an officer from a match and it appears here.'} />
      </div>
      {viewed ? <Details row={viewed} onClose={() => setViewing('')} /> : null}
      {action ? (
        <ConfirmDialog busy={busy} danger={action.kind !== 'send'} icon={action.kind === 'send' ? 'fa-paper-plane' : 'fa-rotate-left'}
          title={action.kind === 'withdraw' ? 'Withdraw assignment' : action.kind === 'send' ? 'Send to officer' : 'Delete old record'}
          confirmLabel={action.kind === 'withdraw' ? 'Withdraw' : action.kind === 'send' ? 'Send' : 'Delete'}
          message={action.kind === 'withdraw' ? `${action.row.dco_name} will be told this assignment is no longer theirs.`
            : action.kind === 'send' ? `${action.row.dco_name} will receive ${fixtureName(action.row)} and can accept it.`
              : 'This older record never reached the officer. Deleting it cannot be undone.'}
          onCancel={() => setAction(null)} onConfirm={() => { void run(); }} />
      ) : null}
    </>
  );
}
