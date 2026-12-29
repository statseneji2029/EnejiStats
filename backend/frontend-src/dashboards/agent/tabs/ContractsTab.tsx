/** Contracts — running contracts of the roster and every proposal sent, with cancel for pending ones. */
import { useEffect, useState } from 'preact/hooks';
import { contractApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import DataTable from '../components/DataTable';
import SubTabs from '../components/SubTabs';
import { Loadable, Metric, SectionHead, Tag } from '../components/ui';
import { errorText, formatDate, text } from '../lib/format';
import { daysLeft, proposalMeta } from '../lib/players';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { AgentContract, Proposal } from '../types';

type View = 'contracts' | 'proposals';

export default function ContractsTab({ active }: { active: boolean }) {
  const { uid, toast, version, refresh, requested, goTab } = useDash();
  const [view, setView] = useState<View>('contracts');
  const contracts = useLoad((signal) => contractApi.contracts(uid, signal), [uid, version], active);
  const proposals = useLoad((signal) => contractApi.proposals(uid, signal), [uid, version], active);
  const [cancel, setCancel] = useState<Proposal | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (requested?.tab === 'contracts' && (requested.view === 'contracts' || requested.view === 'proposals')) setView(requested.view);
  }, [requested]);

  const confirmCancel = async () => {
    if (!cancel) return;
    setBusy(true);
    try {
      await contractApi.cancel(uid, cancel.id);
      toast('Proposal cancelled. The player has been told.', 'success');
      setCancel(null);
      refresh();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setBusy(false);
    }
  };

  const rows = contracts.data?.contracts ?? [];
  const count = (status: string) => rows.filter((row) => row.status === status).length;
  const pending = (proposals.data?.proposals ?? []).filter((row) => text(row.status).toLowerCase() === 'pending').length;

  return (
    <>
      <div class="metrics-grid ag-metrics">
        <Metric label="Contracts on record" value={rows.length} icon="fa-folder-open" />
        <Metric label="Active" value={count('active') + count('accepted') + count('signed')} icon="fa-circle-check" tone="good" />
        <Metric label="Expiring soon" value={count('expiring_soon')} icon="fa-hourglass-half" tone={count('expiring_soon') ? 'alert' : undefined} />
        <Metric label="Proposals awaiting reply" value={pending} icon="fa-paper-plane" onClick={() => setView('proposals')} />
      </div>
      <div class="card">
        <SectionHead title="Contracts and proposals" icon="fa-file-signature" note="A proposal becomes a contract when the player accepts it with the verification code.">
          <button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('find')}><i class="fas fa-plus" aria-hidden="true"></i> New proposal</button>
        </SectionHead>
        <SubTabs<View> label="Contract views" active={view} onChange={setView} items={[
          { id: 'contracts', label: 'Contracts', icon: 'fa-file-contract' },
          { id: 'proposals', label: 'Proposals sent', icon: 'fa-paper-plane', badge: pending, badgeTone: 'amber' },
        ]} />
        {view === 'contracts' ? (
          <Loadable state={contracts} label="Contracts">
            {(data) => (
              <DataTable<AgentContract> caption="Contracts" rows={data.contracts} rowKey={(row) => row.contractId || row.id} pageSize={12} tableClass="ag-table"
                emptyIcon="fa-file-contract" emptyTitle="No contracts yet" emptyHint="Contracts appear when a player accepts your proposal or when you add a player with contract dates."
                columns={[
                  { key: 'player', header: 'Player', render: (row) => <><strong>{row.playerName}</strong><div class="ag-muted ag-mono">{row.playerId}</div></> },
                  { key: 'club', header: 'Club', render: (row) => text(row.club) || '—' },
                  { key: 'start', header: 'Start', render: (row) => formatDate(row.startDate) || '—' },
                  { key: 'end', header: 'End', render: (row) => {
                    const days = daysLeft(row.endDate);
                    return <>{formatDate(row.endDate) || '—'}{days !== null && days >= 0 && days <= 60 ? <div class="ag-reason">{days} day{days === 1 ? '' : 's'} left</div> : null}</>;
                  } },
                  { key: 'status', header: 'Status', render: (row) => { const meta = proposalMeta(row.status); return <><Tag tone={meta.tone}>{meta.label}</Tag>{row.declinedReason ? <div class="ag-reason">{row.declinedReason}</div> : null}</>; } },
                  { key: 'signed', header: 'Signed', render: (row) => formatDate(row.signedDate) || '—' },
                ]} />
            )}
          </Loadable>
        ) : (
          <Loadable state={proposals} label="Proposals">
            {(data) => (
              <DataTable<Proposal> caption="Proposals sent" rows={data.proposals} rowKey={(row) => row.id} pageSize={12} tableClass="ag-table"
                emptyIcon="fa-paper-plane" emptyTitle="No proposals sent yet" emptyHint="Open Find Players and send a proposal to a player you want to represent."
                columns={[
                  { key: 'player', header: 'Player', render: (row) => <><strong>{row.playerName}</strong><div class="ag-muted ag-mono">{row.playerId}</div></> },
                  { key: 'period', header: 'Proposed period', render: (row) => `${formatDate(row.startDate) || '—'} → ${formatDate(row.endDate) || '—'}` },
                  { key: 'sent', header: 'Sent', render: (row) => formatDate(row.createdAt) || '—' },
                  { key: 'code', header: 'Verification code', render: (row) => (row.verificationCode && text(row.status).toLowerCase() === 'pending' ? <span class="ag-proposal-code">{row.verificationCode}</span> : '—') },
                  { key: 'status', header: 'Status', render: (row) => { const meta = proposalMeta(row.status); return <Tag tone={meta.tone}>{meta.label}</Tag>; } },
                  { key: 'actions', header: '', render: (row) => (text(row.status).toLowerCase() === 'pending'
                    ? <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setCancel(row)}>Cancel</button> : null) },
                ]} />
            )}
          </Loadable>
        )}
      </div>
      {cancel ? (
        <ConfirmDialog title="Cancel this proposal?" icon="fa-ban" danger busy={busy} confirmLabel="Cancel proposal"
          message={`${cancel.playerName} will be told that you withdrew your proposal.`} onConfirm={confirmCancel} onCancel={() => setCancel(null)} />
      ) : null}
    </>
  );
}
