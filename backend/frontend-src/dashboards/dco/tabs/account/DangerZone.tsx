/**
 * DangerZone — asks the EnejiStats team to delete this data collection officer account.
 *
 * Nothing is deleted from here: the request, with the written reason, goes to
 * the admin dashboard (Users → Deletion requests) and the account stays
 * active until an administrator approves it. A pending request can be
 * withdrawn. State comes from GET /api/account/deletion (account_deletion_routes.py),
 * which always answers for the signed-in account.
 */
import { useEffect, useState } from 'preact/hooks';
import { ApiError, apiCall, jsonBody } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import { formatDateTime } from '../../lib/format';
import { useDco } from '../../state/useDco';

interface DeletionRequest { request_id: string; status: string; reason: string; requested_at?: string | null; decided_at?: string | null; admin_note?: string; }
interface DeletionState { request: DeletionRequest | null; message?: string; }

const REASON_MIN_LENGTH = 10; // enforced by account_deletion.clean_reason on the server
const ENDPOINT = '/account/deletion';

export default function DangerZone({ active, accountName }: { active: boolean; accountName: string }) {
  const { toast, logout } = useDco();
  const [request, setRequest] = useState<DeletionRequest | null | undefined>(undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [dialog, setDialog] = useState<'delete' | 'withdraw' | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active || request !== undefined) return undefined;
    const controller = new AbortController();
    setLoadFailed(false);
    apiCall<DeletionState>(ENDPOINT, { signal: controller.signal })
      .then((result) => setRequest(result?.request ?? null))
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); });
    return () => controller.abort();
  }, [active, request]);

  const pending = request?.status === 'pending';
  const declined = request?.status === 'declined';

  const submit = async (reason: string) => {
    setBusy(true);
    try {
      const result = await apiCall<DeletionState>(ENDPOINT, jsonBody('POST', { reason }));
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
      const result = await apiCall<DeletionState>(ENDPOINT, { method: 'DELETE' });
      setRequest(result?.request ?? null);
      setDialog(null);
      toast(result?.message || 'Your deletion request has been withdrawn.', 'success');
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) { setRequest(undefined); setDialog(null); }
      toast(error instanceof ApiError ? error.message : 'Your request could not be withdrawn. Please try again.', 'error');
    } finally { setBusy(false); }
  };

  return (
    <div class="card danger-zone">
      <h4 class="danger-title"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Danger Zone</h4>
      <p class="danger-hint">Deleting your account is permanent. Your profile, assignment history and any unpaid balance will be removed, so request your payouts first. An administrator reviews every request before anything is removed.</p>

      {pending && request ? (
        <div class="danger-note" role="status">
          <strong><i class="fas fa-hourglass-half" aria-hidden="true"></i> Deletion request waiting for review</strong>
          <span>Sent {formatDateTime(request.requested_at) || 'recently'}. Your account stays active until an administrator confirms.</span>
          <span class="danger-note__reason"><b>Your reason:</b> {request.reason}</span>
        </div>
      ) : null}
      {declined && request ? (
        <div class="danger-note danger-note--info" role="status">
          <strong><i class="fas fa-circle-info" aria-hidden="true"></i> Your last deletion request was not approved</strong>
          {request.admin_note ? <span class="danger-note__reason"><b>Reason given:</b> {request.admin_note}</span> : null}
        </div>
      ) : null}
      {loadFailed ? <p class="danger-hint" role="alert">We could not check whether you already have a deletion request. You can still send one.</p> : null}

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
          reasonPlaceholder="e.g. I am no longer available to track matches."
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
