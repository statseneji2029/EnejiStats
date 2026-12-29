/**
 * Deletion requests — players and clubs ask for their account to be deleted from
 * their Account tab, with a written reason. Each request is one card here.
 * Approving deletes the account and emails the owner; declining keeps the
 * account and tells the owner why. (GET/POST /admin/account-deletions)
 */
import { useState } from 'preact/hooks';
import { usersApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import { Busy, Chips, Identity, KeyValues, Live, Pager, RefreshButton, Section, StatusBadge } from '../../components/ui';
import { fmtDate, fmtDateTime, human, listOf, timeAgo, toNumber } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

/** Roles that can ask for their own account to be deleted (account_deletion.ROLE_LABELS). */
const ROLE_NAMES: Record<string, string> = {
  player: 'Player', club: 'Club', scout: 'Scout', agent: 'Agent', dco: 'Data Collection Officer', supervisor: 'Supervisor',
};

type Status = 'pending' | 'approved' | 'declined' | 'withdrawn';
const PAGE_SIZE = 12;

export default function DeletionRequests({ active }: { active: boolean }) {
  const { toast, refreshQueue } = useAdmin();
  const [status, setStatus] = useState<Status>('pending');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ row: Dict; approve: boolean } | null>(null);
  const { busy, run } = useAction(toast);
  const { data, loading, error, reload } = useLoad<Dict>((signal) => usersApi.deletionRequests({ status, page, limit: PAGE_SIZE }, signal), [status, page], active);

  const rows = listOf<Dict>(data, ['requests']);
  const summary: Dict = data?.summary || {};
  const after = () => { reload(); refreshQueue(); };
  const pickStatus = (next: Status) => { setStatus(next); setPage(1); };

  const decide = async (reason: string) => {
    if (!dialog) return;
    const { row, approve } = dialog;
    const ok = await run(`${approve ? 'approve' : 'decline'}:${row.request_id}`, () => usersApi.decideDeletion(String(row.request_id), approve, reason),
      approve ? `${row.user_name || 'The account'} has been deleted.` : `Request declined. ${row.user_name || 'The owner'} has been notified.`);
    if (ok) { setDialog(null); after(); }
  };

  return (
    <Section title="Account deletion requests" icon="fa-user-xmark"
      note="Sent by players and clubs from their Account tab. Approving deletes the account permanently and emails the owner. Declining keeps the account and tells the owner why."
      actions={<RefreshButton onClick={after} busy={loading} />}>
      <Chips<Status> label="Request status" active={status} onChange={pickStatus} items={[
        { id: 'pending', label: 'Waiting', count: toNumber(summary.pending) }, { id: 'approved', label: 'Deleted', count: toNumber(summary.approved) },
        { id: 'declined', label: 'Declined', count: toNumber(summary.declined) }, { id: 'withdrawn', label: 'Withdrawn', count: toNumber(summary.withdrawn) },
      ]} />
      <Live loading={loading} error={error} onRetry={reload} label="Loading deletion requests…" hasData={!!data}>
        {rows.length ? (
          <div class="card-grid card-grid--wide">
            {rows.map((row) => {
              const account: Dict = row.account || {};
              const isPending = row.status === 'pending';
              const uid = String(row.user_id || '');
              return (
                <article key={String(row.request_id || row._id)} class="item-card">
                  <header class="item-card__head">
                    <Identity name={String(account.name || row.user_name || 'Unnamed account')} sub={<span class="ad-mono">{uid || 'No account ID'}</span>} tone={row.user_type === 'club' ? 'gold' : 'blue'} />
                    <span class="item-card__tags"><span class="pill pill-role">{ROLE_NAMES[String(row.user_type || '')] ?? human(row.user_type || 'account')}</span><StatusBadge value={row.status} label={row.status === 'approved' ? 'Deleted' : undefined} /></span>
                  </header>
                  <div class="reason-box">
                    <span class="reason-box__label">Reason given by the {(ROLE_NAMES[String(row.user_type || '')] ?? 'account owner').toLowerCase()}</span>
                    <p>{row.reason || 'No reason recorded.'}</p>
                  </div>
                  <KeyValues items={[
                    ['Email', account.email || row.user_email],
                    ['Phone', account.phone],
                    ['Requested', row.requested_at ? `${fmtDateTime(row.requested_at)} (${timeAgo(row.requested_at)})` : ''],
                    ['Member since', account.created_at ? fmtDate(account.created_at) : ''],
                    ['Request ID', <span class="ad-mono">{row.request_id}</span>],
                    ...(isPending ? [] : [['Decided', row.decided_at ? fmtDateTime(row.decided_at) : ''], ['Admin note', row.admin_note]] as [string, string][]),
                  ]} />
                  {isPending && !row.account_exists ? <div class="info-note info-note--warn">This account no longer exists. Approving will simply close the request.</div> : null}
                  {isPending ? (
                    <footer class="item-card__actions">
                      <button type="button" class="btn btn-outline btn-sm" disabled={!!busy} onClick={() => setDialog({ row, approve: false })}><i class="fas fa-xmark" aria-hidden="true"></i> Decline</button>
                      <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setDialog({ row, approve: true })}><Busy busy={busy === `approve:${row.request_id}`} idle={<><i class="fas fa-trash" aria-hidden="true"></i> Delete account</>} /></button>
                    </footer>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : <EmptyState icon="fa-circle-check" title={status === 'pending' ? 'No deletion requests are waiting' : `No ${status === 'approved' ? 'deleted' : status} requests`} hint="Requests sent from the player and club Account tabs appear here." />}
        <Pager page={page} pageSize={PAGE_SIZE} total={toNumber(data?.total)} onPage={setPage} busy={loading} />
      </Live>
      {dialog ? (dialog.approve ? (
        <ConfirmDialog title="Delete account permanently" icon="fa-trash" danger
          message={`${dialog.row.user_name || 'This account'} (${dialog.row.user_id}) asked for this. The account, its wallet and its sign-in are removed and cannot be restored. The owner is emailed. Their reason: "${dialog.row.reason || 'none given'}"`}
          confirmLabel="Delete account" reasonLabel="Note for the record" busy={busy.startsWith('approve')} onConfirm={decide} onCancel={() => setDialog(null)} />
      ) : (
        <ConfirmDialog title="Decline deletion request" icon="fa-user-shield"
          message={`${dialog.row.user_name || 'The owner'} keeps the account and is told the request was not approved, with the reason you give.`}
          confirmLabel="Decline request" reasonLabel="Reason shown to the account owner" reasonRequired busy={busy.startsWith('decline')} onConfirm={decide} onCancel={() => setDialog(null)} />
      )) : null}
    </Section>
  );
}
