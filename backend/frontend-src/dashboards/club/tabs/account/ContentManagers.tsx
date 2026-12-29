/** ContentManagers — agreements that let a content manager request statistics from the club's wallet. */
import { useCallback, useEffect, useState } from 'preact/hooks';
import { ApiError, clubApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import { fmtDate } from '../../lib/format';
import { useDashboard } from '../../state/useClubDashboard';
import type { ContentManagerAgreement } from '../../types';

const CODE_LENGTH = 12;
const TONE: Record<string, string> = { Active: 'badge-green', Pending: 'badge-yellow' };

export default function ContentManagers({ active }: { active: boolean }) {
  const { uid, toast, reload } = useDashboard();
  const [rows, setRows] = useState<ContentManagerAgreement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [ending, setEnding] = useState<ContentManagerAgreement | null>(null);

  const load = useCallback(() => clubApi.contentManagers(uid)
    .then((result) => { setRows(result.contracts); setFailed(false); }).catch(() => setFailed(true)), [uid]);
  useEffect(() => { if (active) void load(); }, [active, load]);

  const run = async (id: string, job: () => Promise<unknown>, done: string) => {
    setBusy(id);
    try { await job(); toast(done, 'success'); setEnding(null); }
    catch (error) { toast(error instanceof ApiError ? error.message : 'The agreement could not be updated.', 'error'); }
    finally { setBusy(''); void load(); void reload(['notifications']); }
  };

  return (
    <div class="card">
      <div class="card-title"><i class="fas fa-user-tie" aria-hidden="true"></i> Content Manager</div>
      <p class="settings-section__hint">A content manager with an active agreement can request stats for your club and its players. <strong>Your club's tokens pay for those requests.</strong></p>
      {rows === null ? (failed ? <EmptyState tone="error" title="Agreements could not be loaded" onRetry={() => { void load(); }} /> : <EnejiLoader variant="inline" label="Loading agreements…" />)
        : rows.length === 0 ? <EmptyState compact icon="fa-file-signature" title="No agreements yet" hint="A content manager can send your club an agreement. It appears here for you to accept or decline." />
        : rows.map((row) => {
          const id = row.contract_id;
          const code = codes[id] || '';
          return (
            <article key={id} class="cm-agreement-row" aria-label={`Agreement with ${row.manager_name}`}>
              <header><strong>{row.manager_name || 'Content Manager'}</strong><span class={`badge ${TONE[row.status] ?? 'badge-gray'}`}>{row.starts_later ? `Starts ${fmtDate(row.start_date)}` : row.status}</span></header>
              <p>{row.title} · {fmtDate(row.start_date)} to {fmtDate(row.end_date)}</p>
              {row.responsibilities ? <p>{row.responsibilities}</p> : null}
              {row.message ? <blockquote>{row.message}</blockquote> : null}
              {row.termination_reason ? <p>Reason: {row.termination_reason}</p> : null}
              {row.status === 'Pending' ? (
                <form onSubmit={(event) => { event.preventDefault(); void run(id, () => clubApi.answerContentManager(uid, id, 'accept', code), 'Agreement accepted.'); }}>
                  <p>Verification code: <strong class="cd-mono">{row.verification_code}</strong></p>
                  <div class="form-group">
                    <label for={`cd-cm-${id}`}>Type the code to accept</label>
                    <input id={`cd-cm-${id}`} class="cd-mono" value={code} maxLength={CODE_LENGTH} autocomplete="off" spellcheck={false}
                      onInput={(event) => { const value = event.currentTarget.value.toUpperCase(); setCodes((all) => ({ ...all, [id]: value })); }} />
                  </div>
                  <div class="btn-row">
                    <button type="submit" class="btn btn-primary btn-sm" disabled={code.length !== CODE_LENGTH || !!busy}>Accept agreement</button>
                    <button type="button" class="btn btn-outline btn-sm" disabled={!!busy} onClick={() => { void run(id, () => clubApi.answerContentManager(uid, id, 'decline', ''), 'Agreement declined.'); }}>Decline</button>
                  </div>
                </form>
              ) : row.status === 'Active' ? <button type="button" class="btn btn-outline btn-sm" disabled={!!busy} onClick={() => setEnding(row)}>End agreement</button> : null}
            </article>
          );
        })}
      {ending ? (
        <ConfirmDialog danger icon="fa-link-slash" title="End this agreement?" confirmLabel="End agreement" reasonLabel="Reason" busy={busy === ending.contract_id}
          message={`${ending.manager_name} will no longer be able to request stats with your club's tokens. Requests already submitted are not affected.`}
          onConfirm={(reason) => { void run(ending.contract_id, () => clubApi.endContentManager(uid, ending.contract_id, reason), 'Agreement ended.'); }} onCancel={() => { if (!busy) setEnding(null); }} />
      ) : null}
    </div>
  );
}
