/** Reports — create a report about the portfolio or one player, read and print the saved ones. */
import { useEffect, useState } from 'preact/hooks';
import { reportApi, rosterApi } from '../api';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import { BusyButton, Field, Loadable, SectionHead, Tag } from '../components/ui';
import { errorText, formatDateTime, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { AgentReport } from '../types';

const TYPES: { value: string; label: string; needsPlayer?: boolean }[] = [
  { value: 'portfolio_summary', label: 'Portfolio summary' },
  { value: 'player_performance', label: 'Player performance', needsPlayer: true },
  { value: 'contract_status', label: 'Contract status' },
  { value: 'market_valuation', label: 'Market valuation', needsPlayer: true },
  { value: 'scouting_note', label: 'Scouting note', needsPlayer: true },
];
const label = (type: string) => TYPES.find((item) => item.value === type)?.label ?? titleCase(type);

function NewReportModal({ onClose }: { onClose: () => void }) {
  const { uid, toast, refresh } = useDash();
  const roster = useLoad((signal) => rosterApi.list(uid, signal), [uid]);
  const [type, setType] = useState(TYPES[0].value);
  const [playerId, setPlayerId] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsPlayer = !!TYPES.find((item) => item.value === type)?.needsPlayer;
  const valid = !needsPlayer || !!playerId;

  const submit = async (event: Event) => {
    event.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      await reportApi.create(uid, { type, playerId: playerId || undefined, notes: notes.trim() || undefined });
      toast('Report saved.', 'success');
      refresh();
      onClose();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-file-circle-plus" aria-hidden="true"></i> New report</>} onClose={onClose} width={520} labelId="ag-report">
      <form onSubmit={submit} noValidate>
        <Field label="Report type" value={type} onInput={setType} options={TYPES.map(({ value, label: text }) => ({ value, label: text }))} required />
        <Field label={needsPlayer ? 'Player' : 'Player (optional)'} value={playerId} onInput={setPlayerId} required={needsPlayer}
          options={[{ value: '', label: roster.loading ? 'Loading your players…' : needsPlayer ? 'Select a player' : 'All players' }, ...(roster.data?.players ?? []).map((player) => ({ value: player.id, label: `${player.name}${player.position ? ` (${player.position})` : ''}` }))]}
          hint={!roster.loading && !roster.data?.players.length ? 'You have no players on your roster yet.' : undefined} />
        <Field label="Notes" value={notes} onInput={setNotes} rows={5} maxLength={4000} placeholder="Observations, recommendations or context for this report." />
        {error ? <p class="ag-reason" role="alert">{error}</p> : null}
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} disabled={!valid} busyLabel="Saving…">Save report</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}

export default function ReportsTab({ active }: { active: boolean }) {
  const { uid, version, requested, user } = useDash();
  const reports = useLoad((signal) => reportApi.list(uid, signal), [uid, version], active);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<AgentReport | null>(null);
  const [filter, setFilter] = useState('');

  useEffect(() => { if (requested?.tab === 'reports' && requested.view === 'new') setCreating(true); }, [requested]);

  return (
    <>
      <div class="card">
        <SectionHead title="Reports" icon="fa-chart-line" note="Reports you saved about your portfolio and your players.">
          <select class="ag-select" value={filter} aria-label="Filter by report type" onChange={(event) => setFilter(event.currentTarget.value)}>
            <option value="">All types</option>
            {TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
          <button type="button" class="btn btn-primary btn-sm" onClick={() => setCreating(true)}><i class="fas fa-plus" aria-hidden="true"></i> New report</button>
        </SectionHead>
        <Loadable state={reports} label="Reports">
          {(data) => {
            const rows = data.reports.filter((report) => !filter || report.type === filter);
            if (!data.reports.length) return <EmptyState icon="fa-file-lines" title="No reports yet" hint="Create a report to keep a dated record of a player or of your portfolio." />;
            if (!rows.length) return <EmptyState icon="fa-filter" title="No report of this type" />;
            return (
              <ul class="ag-list">
                {rows.map((report) => (
                  <li key={report.id}>
                    <span class="ag-list__main">
                      <strong>{label(report.type)} — {report.playerName}</strong>
                      <span>{formatDateTime(report.createdAt)}{report.notes ? ` · ${report.notes.slice(0, 110)}${report.notes.length > 110 ? '…' : ''}` : ''}</span>
                    </span>
                    <Tag tone="green">{titleCase(report.status)}</Tag>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => setOpen(report)}>Open</button>
                  </li>
                ))}
              </ul>
            );
          }}
        </Loadable>
      </div>
      {creating ? <NewReportModal onClose={() => setCreating(false)} /> : null}
      {open ? (
        <ModalDrawer title={label(open.type)} onClose={() => setOpen(null)} width={600} labelId="ag-report-view">
          <div class="ag-kv">
            <dl class="kv-grid">
              <dt class="kv-k">Subject</dt><dd class="kv-v">{open.playerName}</dd>
              <dt class="kv-k">Created</dt><dd class="kv-v">{formatDateTime(open.createdAt)}</dd>
              <dt class="kv-k">Prepared by</dt><dd class="kv-v">{user.name || user.full_name || uid}</dd>
              <dt class="kv-k">Status</dt><dd class="kv-v">{titleCase(open.status)}</dd>
            </dl>
          </div>
          <h3 class="ag-sub">Notes</h3>
          {open.notes ? <p class="ag-prose">{open.notes}</p> : <p class="ag-muted">No notes were written for this report.</p>}
          <div class="btn-row no-print" style="justify-content:flex-end;margin-top:1rem;">
            <button type="button" class="btn btn-outline" onClick={() => window.print()}><i class="fas fa-print" aria-hidden="true"></i> Print</button>
            <button type="button" class="btn btn-primary" onClick={() => setOpen(null)}>Close</button>
          </div>
        </ModalDrawer>
      ) : null}
    </>
  );
}
