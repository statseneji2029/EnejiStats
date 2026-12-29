/**
 * DangerZone — asks the EnejiStats team to delete this player account.
 *
 * Nothing is deleted from here: the request, with the written reason, goes to
 * the admin dashboard (Users → Deletion requests) and the account stays
 * active until an administrator approves it. A pending request can be
 * withdrawn. State comes from GET /player/{uid}/account-deletion.
 */
import { useEffect, useState } from 'preact/hooks';
import { ApiError, playerApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import { fmtDateTime } from '../../lib/format';
import { useDashboard } from '../../state/usePlayerDashboard';
import type { DeletionRequest } from '../../types';

const REASON_MIN_LENGTH = 10; // enforced by account_deletion.clean_reason on the server

export default function DangerZone({ active, accountName }: { active: boolean; accountName: string }) {
  const { uid, toast, logout } = useDashboard();
  const [request, setRequest] = useState<DeletionRequest | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [dialog, setDialog] = useState<'delete' | 'withdraw' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active || request !== undefined) return undefined;
    const controller = new AbortController();
    setLoadFailed(false);
    playerApi.deletionRequest(uid, controller.signal)
      .then((result) => setRequest(result?.request ?? null))
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [active, request, uid]);

  const pending = request?.status === 'pending';
  const declined = request?.status === 'declined';

  const submit = async (reason: string) => {
    setBusy(true);
    try {
      const result = await playerApi.requestDeletion(uid, reason);
      setRequest(result?.request ?? null);
      setLoadFailed(false);
      setDialog(null);
      toast(result?.message || 'Your deletion request has been sent to the EnejiStats team.', 'warning', 7000);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) { setRequest(undefined); setDialog(null); }
      toast(error instanceof ApiError ? error.message : 'Your request could not be submitted. Please try again or contact support@enejistats.com.', 'error');
    } finally { setBusy(false); }
  };

  const withdraw = async () => {
    setBusy(true);
    try {
      const result = await playerApi.withdrawDeletion(uid);
      setRequest(result?.request ?? null);
      setDialog(null);
      toast(result?.message || 'Your deletion request has been withdrawn.', 'success');
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) { setRequest(undefined); setDialog(null); }
      toast(error instanceof ApiError ? error.message : 'Your request could not be withdrawn. Please try again.', 'error');
    } finally { setBusy(false); }
  };

  return (
    <div class="settings-section">
      <h4 class="danger-title">Danger Zone</h4>
      <p class="settings-section__hint">Deleting your account is permanent. Your profile, statistics and token balance will be removed. An administrator reviews every request before anything is removed.</p>

      {pending && request ? (
        <div class="danger-note" role="status">
          <strong><i class="fas fa-hourglass-half" aria-hidden="true"></i> Deletion request waiting for review</strong>
          <span>Sent {fmtDateTime(request.requested_at) || 'recently'}. Your account stays active until an administrator confirms.</span>
          <span class="danger-note__reason"><b>Your reason:</b> {request.reason}</span>
        </div>
      ) : null}
      {declined && request ? (
        <div class="danger-note danger-note--info" role="status">
          <strong><i class="fas fa-circle-info" aria-hidden="true"></i> Your last deletion request was not approved</strong>
          {request.admin_note ? <span class="danger-note__reason"><b>Reason given:</b> {request.admin_note}</span> : null}
        </div>
      ) : null}
      {loadFailed ? <p class="settings-section__hint" role="alert">We could not check whether you already have a deletion request. You can still send one.</p> : null}

      <div class="btn-row">
        {pending
          ? <button type="button" class="btn btn-outline btn-sm" onClick={() => setDialog('withdraw')}><i class="fas fa-rotate-left" aria-hidden="true"></i> Withdraw Request</button>
          : <button type="button" class="btn btn-danger btn-sm" disabled={request === undefined && !loadFailed} onClick={() => setDialog('delete')}><i class="fas fa-trash" aria-hidden="true"></i> Delete Account</button>}
        <button type="button" class="btn btn-outline btn-sm" onClick={logout}><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Logout</button>
      </div>

      {dialog === 'delete' ? (
        <ConfirmDialog danger icon="fa-trash" title="Delete your account?"
          message={`You are asking EnejiStats to permanently delete ${accountName}. This cannot be undone once an administrator approves it. To make sure this is not a mistake, tell us why you want to delete the account.`}
          reasonLabel="Reason for deleting your account" reasonRequired reasonMinLength={REASON_MIN_LENGTH}
          reasonPlaceholder="e.g. I have retired from football and no longer need a profile."
          confirmLabel="Yes, request deletion" busy={busy}
          onConfirm={(reason) => { void submit(reason); }} onCancel={() => setDialog(null)} />
      ) : null}
      {dialog === 'withdraw' ? (
        <ConfirmDialog icon="fa-rotate-left" title="Withdraw deletion request"
          message="Your account will stay exactly as it is and the EnejiStats team will no longer review this request."
          confirmLabel="Withdraw request" busy={busy}
          onConfirm={() => { void withdraw(); }} onCancel={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
