/**
 * Contracts — active agent contract, pending proposals (accepted with a
 * 12-character verification code), history, and content-manager agreements.
 */
import { useState } from 'preact/hooks';
import { ApiError, playerApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable, { type Column } from '../../components/DataTable';
import EmptyState from '../../components/EmptyState';
import SubTabs from '../../components/SubTabs';
import { copyText, daysUntil, fmtDate } from '../../lib/format';
import { useDashboard } from '../../state/usePlayerDashboard';
import type { AgentContract, ContentManagerContract } from '../../types';

type ContractView = 'active' | 'requests' | 'history' | 'contentManager';
const CODE_LENGTH = 12;
const LEGAL_NOTE = 'This contract is facilitated by EnejiStats as a platform communication tool only. EnejiStats is not a party to this agreement, does not guarantee its enforceability, and bears no legal liability.';

const HISTORY_COLUMNS: Column<AgentContract>[] = [
  { key: 'agent', header: 'Agent', render: (c) => c.agent_name || '—' },
  { key: 'agency', header: 'Agency', render: (c) => c.agency || '—' },
  { key: 'start', header: 'Start Date', render: (c) => fmtDate(c.start_date) },
  { key: 'end', header: 'End Date', render: (c) => fmtDate(c.end_date) },
  { key: 'status', header: 'Status', render: (c) => <span class={`badge ${c.status === 'Expired' ? 'badge-gray' : c.status === 'Active' ? 'badge-green' : 'badge-yellow'}`}>{c.status || '—'}</span> },
];

export function contractStatus(contract: AgentContract | null) {
  const days = daysUntil(contract?.end_date);
  return {
    days,
    className: days > 7 ? 'cs-active' : days > 0 ? 'cs-expiring' : 'cs-expired',
    text: days > 7 ? 'Active' : days > 0 ? 'Expiring Soon' : 'Expired',
  };
}

export default function Contracts() {
  const { data, uid, toast, reload, patch, failed } = useDashboard();
  const { activeContract, contractRequests, contractHistory, contentManagerContracts } = data;
  const [view, setView] = useState<ContractView>('active');
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [cmCodes, setCmCodes] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [terminating, setTerminating] = useState<ContentManagerContract | null>(null);

  const status = contractStatus(activeContract);
  const pendingCm = contentManagerContracts.filter((c) => String(c.status || '').toLowerCase() === 'pending').length;
  const errorMessage = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

  const copyCode = async (id: string, code: string) => {
    if (await copyText(code)) { setCopied(id); window.setTimeout(() => setCopied((current) => (current === id ? null : current)), 2000); }
    else toast('Copy failed', 'error');
  };

  const respond = async (requestId: string, action: 'accept' | 'decline') => {
    const code = (codes[requestId] || '').trim().toUpperCase();
    if (action === 'accept' && code.length !== CODE_LENGTH) { toast('Enter the full 12-character code', 'warning'); return; }
    setBusy(requestId);
    try {
      const result = await playerApi.respondContract(uid, requestId, action, code);
      if (result?.success === false) { toast(result.detail || 'Action failed', 'error'); return; }
      toast(action === 'accept' ? 'Contract signed!' : 'Declined.', action === 'accept' ? 'success' : 'info');
      // The server may auto-decline other proposals; always show its version.
      patch((current) => ({ contractRequests: current.contractRequests.filter((r) => (r.request_id || r._id) !== requestId) }));
      await reload(['contracts', 'notifications', 'contactCard']);
      if (action === 'accept') setView('active');
    } catch (error) {
      toast(errorMessage(error, 'Action failed'), 'error');
    } finally { setBusy(null); }
  };

  const respondCm = async (contractId: string, action: 'accept' | 'decline') => {
    const code = String(cmCodes[contractId] || '').trim().toUpperCase();
    if (action === 'accept' && code.length !== CODE_LENGTH) { toast('Enter the full 12-character verification code before accepting the agreement.', 'warning'); return; }
    setBusy(contractId);
    try {
      const result = await playerApi.respondContentManagerContract(uid, contractId, action, code);
      toast(result?.message || (action === 'accept' ? 'Content management agreement accepted.' : 'Content management agreement declined.'), action === 'accept' ? 'success' : 'info');
      await reload(['contentManagerContracts', 'notifications']);
    } catch (error) {
      toast(errorMessage(error, 'Unable to update the content management agreement.'), 'error');
    } finally { setBusy(null); }
  };

  const terminateCm = async (reason: string) => {
    if (!terminating) return;
    const contractId = terminating.contract_id;
    setBusy(contractId);
    try {
      const result = await playerApi.terminateContentManagerContract(uid, contractId, reason);
      toast(result?.message || 'Content management agreement terminated.', 'success');
      setTerminating(null);
      await reload(['contentManagerContracts', 'notifications']);
    } catch (error) {
      toast(errorMessage(error, 'Unable to terminate the content management agreement.'), 'error');
    } finally { setBusy(null); }
  };

  return (
    <div>
      <SubTabs label="Contract views" maxWidth={560} active={view} onChange={setView} items={[
        { id: 'active', label: 'Active Contract' },
        { id: 'requests', label: 'Pending', badge: contractRequests.length },
        { id: 'history', label: 'History' },
        { id: 'contentManager', label: 'Content Manager', badge: pendingCm },
      ]} />

      {failed.includes('contracts') && view !== 'contentManager' ? (
        <div class="card"><EmptyState tone="error" title="Agent contracts could not be loaded" onRetry={() => { void reload(['contracts']); }} /></div>
      ) : null}

      {view === 'active' ? (
        <div class="card">
          <div class="card-title"><i class="fas fa-file-signature" aria-hidden="true"></i> Active Agent Contract</div>
          {activeContract ? (
            <>
              <div class="contract-active-card">
                <span class={`contract-status-badge ${status.className}`}>{status.text}</span>
                <div class="contract-agent-name"><i class="fas fa-user-tie" aria-hidden="true"></i> {activeContract.agent_name} {activeContract.is_verified ? <span class="verified-tick" title="Verified agent">✓</span> : null}</div>
                {activeContract.agency ? <div style="font-size:0.85rem;opacity:0.85;">{activeContract.agency}</div> : null}
                <div class="contract-meta">
                  <span><i class="fas fa-calendar" aria-hidden="true"></i> Start: {fmtDate(activeContract.start_date)}</span>
                  <span><i class="fas fa-calendar-xmark" aria-hidden="true"></i> End: {fmtDate(activeContract.end_date)}</span>
                  {activeContract.signed_date ? <span><i class="fas fa-signature" aria-hidden="true"></i> Signed: {fmtDate(activeContract.signed_date)}</span> : null}
                </div>
                <div class="contract-countdown">{status.days} days remaining</div>
                {status.days <= 2 ? <div class="contract-expiring-note"><i class="fas fa-info-circle" aria-hidden="true"></i> Contract expiring — agents may approach you now</div> : null}
              </div>
              <div class="legal-disclaimer"><i class="fas fa-scale-balanced" aria-hidden="true"></i> {LEGAL_NOTE}</div>
            </>
          ) : <EmptyState icon="fa-user-slash" title="No active agent contract" hint="You are unrepresented and open for agent approach" />}
        </div>
      ) : null}

      {view === 'requests' ? (
        <div class="card">
          <div class="card-title"><i class="fas fa-envelope-open" aria-hidden="true"></i> Pending Contract Requests</div>
          {contractRequests.length === 0 ? <EmptyState icon="fa-inbox" title="No pending contract requests" /> : contractRequests.map((req) => {
            const reqId = String(req.request_id || req._id);
            const reqCode = req.verification_code || '';
            const entered = codes[reqId] || '';
            const isCopied = copied === reqId;
            const inputId = `contract-code-${reqId}`;
            return (
              <div key={reqId} class="contract-request-card">
                <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.4rem;">
                  <span style="font-weight:700;font-size:0.95rem;">{req.agent_name || req.agentName} {req.is_verified ? <span class="verified-tick" title="Verified agent">✓</span> : null}</span>
                  {(req.agency || req.agencyName) ? <span class="badge badge-blue">{req.agency || req.agencyName}</span> : null}
                </div>
                <div class="contract-request-dates">
                  <span><i class="fas fa-calendar" aria-hidden="true"></i> Start: <strong>{fmtDate(req.start_date || (req.proposedStartDate as string))}</strong></span>
                  <span><i class="fas fa-calendar-xmark" aria-hidden="true"></i> End: <strong>{fmtDate(req.end_date || (req.proposedEndDate as string))}</strong></span>
                  <span><i class="fas fa-clock" aria-hidden="true"></i> Sent: {fmtDate(req.created_at || (req.createdAt as string))}</span>
                </div>
                {req.message ? <div class="contract-request-message"><i class="fas fa-quote-left" aria-hidden="true"></i> {req.message}</div> : null}
                {reqCode ? (
                  <div class="verification-code-box">
                    <div style="flex:1;">
                      <div class="verification-code-box__label"><i class="fas fa-key" aria-hidden="true"></i> VERIFICATION CODE</div>
                      <div class="verification-code-box__value">{reqCode}</div>
                    </div>
                    <button type="button" class={`verification-code-box__copy ${isCopied ? 'is-copied' : ''}`} onClick={() => { void copyCode(reqId, reqCode); }}>
                      {isCopied ? <><i class="fas fa-check" aria-hidden="true"></i> Copied!</> : <><i class="fas fa-copy" aria-hidden="true"></i> Copy</>}
                    </button>
                  </div>
                ) : null}
                <div class="legal-disclaimer"><i class="fas fa-scale-balanced" aria-hidden="true"></i> This contract is facilitated by EnejiStats as a platform communication tool only. EnejiStats bears no legal liability.</div>
                <div class="form-group" style="margin-top:0.65rem;">
                  <label for={inputId} style="font-size:0.8rem;">Enter the 12-character verification code to accept{reqCode ? ' (shown above)' : ' (sent to your registered email)'}</label>
                  <input id={inputId} type="text" maxLength={CODE_LENGTH} autocomplete="off" spellcheck={false} class={`code-input ${entered.length === CODE_LENGTH ? 'valid' : ''}`} placeholder="E.g. A7K2M9X4P1Q8" value={entered}
                    onInput={(event) => { const value = event.currentTarget.value.toUpperCase(); setCodes((all) => ({ ...all, [reqId]: value })); }} />
                </div>
                <div class="btn-row">
                  <button type="button" class="btn btn-primary" onClick={() => { void respond(reqId, 'accept'); }} disabled={entered.length !== CODE_LENGTH || busy === reqId}><i class="fas fa-signature" aria-hidden="true"></i> Accept &amp; Sign</button>
                  <button type="button" class="btn btn-outline btn-outline-danger" onClick={() => { void respond(reqId, 'decline'); }} disabled={busy === reqId}><i class="fas fa-times" aria-hidden="true"></i> Decline</button>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {view === 'contentManager' ? (
        <div class="card">
          <div class="card-title"><i class="fas fa-layer-group" aria-hidden="true"></i> Content Management Agreements</div>
          {failed.includes('contentManagerContracts') ? <EmptyState tone="error" title="Agreements could not be loaded" onRetry={() => { void reload(['contentManagerContracts']); }} />
            : contentManagerContracts.length === 0 ? <EmptyState icon="fa-file-signature" title="No content management agreements" hint="A content manager can send you an agreement for approval here." />
            : contentManagerContracts.map((c) => {
              const state = String(c.status || '').toLowerCase();
              const entered = cmCodes[c.contract_id] || '';
              const inputId = `cm-code-${c.contract_id}`;
              return (
                <div key={c.contract_id} class="contract-request-card" style="margin-bottom:0.8rem;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;">
                    <div><strong><i class="fas fa-user-shield" aria-hidden="true"></i> {c.manager_name || 'Content Manager'}</strong><div style="font-size:.8rem;color:#64748b;">{c.title || 'Content Management Agreement'}</div></div>
                    <span class={`badge ${state === 'active' ? 'badge-green' : state === 'pending' ? 'badge-yellow' : 'badge-gray'}`}>{c.status || '—'}</span>
                  </div>
                  <div style="font-size:.8rem;color:#475569;margin-top:.55rem;line-height:1.55;">{c.responsibilities || 'Content management, social publishing and verified match-statistics coordination.'}</div>
                  <div style="font-size:.76rem;color:#64748b;margin-top:.45rem;">Start: <strong>{fmtDate(c.start_date)}</strong> &nbsp; End: <strong>{fmtDate(c.end_date)}</strong></div>
                  {state === 'pending' ? (
                    <>
                      <div class="cm-code-box">
                        <label for={inputId} class="cm-code-box__label"><i class="fas fa-key" aria-hidden="true"></i> 12-CHARACTER VERIFICATION CODE</label>
                        <div style="display:flex;gap:.5rem;align-items:center;">
                          <input id={inputId} class="cm-code-box__input" maxLength={CODE_LENGTH} autocomplete="off" spellcheck={false} value={entered} placeholder="Enter verification code"
                            onInput={(event) => { const value = event.currentTarget.value.toUpperCase(); setCmCodes((all) => ({ ...all, [c.contract_id]: value })); }} />
                          {c.verification_code ? (
                            <button type="button" class="btn btn-outline" onClick={async () => { toast((await copyText(c.verification_code || '')) ? 'Verification code copied.' : 'Copy failed', 'success'); }}><i class="fas fa-copy" aria-hidden="true"></i> Copy</button>
                          ) : null}
                        </div>
                      </div>
                      <div class="btn-row" style="margin-top:.65rem;">
                        <button type="button" class="btn btn-primary" disabled={entered.length !== CODE_LENGTH || busy === c.contract_id} onClick={() => { void respondCm(c.contract_id, 'accept'); }}><i class="fas fa-signature" aria-hidden="true"></i> Accept &amp; Sign</button>
                        <button type="button" class="btn btn-outline btn-outline-danger" disabled={busy === c.contract_id} onClick={() => { void respondCm(c.contract_id, 'decline'); }}><i class="fas fa-times" aria-hidden="true"></i> Decline</button>
                      </div>
                    </>
                  ) : state === 'active' ? (
                    <div class="btn-row" style="margin-top:.65rem;">
                      <button type="button" class="btn btn-outline btn-outline-danger" onClick={() => setTerminating(c)}><i class="fas fa-link-slash" aria-hidden="true"></i> Terminate Agreement</button>
                    </div>
                  ) : null}
                </div>
              );
            })}
        </div>
      ) : null}

      {view === 'history' ? (
        <div class="card">
          <div class="card-title"><i class="fas fa-history" aria-hidden="true"></i> Contract History</div>
          <DataTable caption="Contract history" tableClass="contract-history-table" columns={HISTORY_COLUMNS} rows={contractHistory}
            rowKey={(c, index) => `${c.request_id || c._id || index}`} emptyIcon="fa-folder-open" emptyTitle="No contract history" />
        </div>
      ) : null}

      {terminating ? (
        <ConfirmDialog danger icon="fa-link-slash" title="Terminate agreement"
          message={`End the content management agreement with ${terminating.manager_name || 'your content manager'}? They will lose access to manage your content.`}
          reasonLabel="Reason for terminating this agreement" confirmLabel="Terminate Agreement" busy={busy === terminating.contract_id}
          onConfirm={(reason) => { void terminateCm(reason); }} onCancel={() => setTerminating(null)} />
      ) : null}
    </div>
  );
}
