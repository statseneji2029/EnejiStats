/** All users — search every role, open an account, and act on it (suspend, verify, message, adjust tokens, delete). */
import { useEffect, useState } from 'preact/hooks';
import { usersApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable from '../../components/DataTable';
import { Identity, Live, Pager, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { fmtCount, fmtDate, listOf, toNumber } from '../../lib/format';
import { useAction, useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { PlatformUser } from '../../types';
import UserDetail from './UserDetail';

const ROLES = ['', 'player', 'club', 'scout', 'agent', 'dco', 'supervisor', 'communication_officer', 'customer_care', 'content_manager', 'sub_admin'];
const PAGE_SIZE = 20;

export default function AllUsers({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [openUid, setOpenUid] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ user: PlatformUser; action: 'suspend' | 'activate' } | null>(null);
  const term = useDebounced(search.trim());
  useEffect(() => { setPage(1); }, [term, role, status]);

  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await usersApi.list({ search: term, type: role, status, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<PlatformUser>(response, ['users']), total: toNumber(response.total) };
  }, [term, role, status, page], active);
  const { busy, run } = useAction(toast);

  const act = async (reason: string) => {
    if (!confirm) return;
    const { user, action } = confirm;
    const done = await run('user', () => usersApi.action(user.uid, action, reason), action === 'suspend' ? `${user.name || 'Account'} suspended.` : `${user.name || 'Account'} reactivated.`);
    if (done) { setConfirm(null); reload(); }
  };

  return (
    <Section title="Platform accounts" icon="fa-users" note={data ? `${fmtCount(data.total)} ${data.total === 1 ? 'account matches' : 'accounts match'} the current filters` : 'Search across every role'} actions={<RefreshButton onClick={reload} busy={loading} />}>
      <div class="toolbar">
        <div class="toolbar__search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input type="search" value={search} placeholder="Search by name, email or account ID" aria-label="Search users" onInput={(event) => setSearch(event.currentTarget.value)} />
        </div>
        <select class="ad-select" aria-label="Role" value={role} onChange={(event) => setRole(event.currentTarget.value)}>
          {ROLES.map((item) => <option key={item} value={item}>{item ? item.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'All roles'}</option>)}
        </select>
        <select class="ad-select" aria-label="Status" value={status} onChange={(event) => setStatus(event.currentTarget.value)}>
          <option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="pending">Pending approval</option>
        </select>
      </div>

      <Live loading={loading} error={error} onRetry={reload} label="Loading accounts…" hasData={!!data}>
        <DataTable<PlatformUser> caption="Platform accounts" tableClass="ad-table" rows={data?.rows ?? []} rowKey={(row) => `${row.role}:${row.uid}`}
          emptyIcon="fa-user-slash" emptyTitle="No accounts match these filters" emptyHint="Change the search, role or status."
          columns={[
            { key: 'account', header: 'Account', render: (row) => <Identity name={row.name || 'Unnamed'} sub={<span class="ad-mono">{row.uid}</span>} /> },
            { key: 'role', header: 'Role', render: (row) => <RoleBadge role={row.role} /> },
            { key: 'email', header: 'Email', render: (row) => row.email || '—' },
            { key: 'joined', className: 'nowrap', header: 'Joined', render: (row) => fmtDate(row.created_at) },
            { key: 'tokens', className: 'nowrap', header: 'Tokens', render: (row) => fmtCount(row.token_balance) },
            { key: 'status', className: 'nowrap', header: 'Status', render: (row) => <><StatusBadge value={row.is_active === false ? 'suspended' : 'active'} />{row.is_verified ? <i class="fas fa-circle-check verified" title="Email verified" aria-label="Email verified"></i> : null}</> },
            { key: 'actions', header: 'Actions', render: (row) => (
              <div class="btn-row btn-row--tight">
                <button type="button" class="btn btn-outline btn-sm" onClick={() => setOpenUid(row.uid)}><i class="fas fa-eye" aria-hidden="true"></i> Open</button>
                {row.is_active === false
                  ? <button type="button" class="btn btn-success btn-sm" onClick={() => setConfirm({ user: row, action: 'activate' })}>Activate</button>
                  : <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setConfirm({ user: row, action: 'suspend' })}>Suspend</button>}
              </div>
            ) },
          ]} />
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>

      {openUid ? <UserDetail uid={openUid} onClose={() => setOpenUid(null)} onChanged={reload} /> : null}
      {confirm ? (
        <ConfirmDialog title={confirm.action === 'suspend' ? 'Suspend account' : 'Reactivate account'} icon={confirm.action === 'suspend' ? 'fa-user-lock' : 'fa-user-check'}
          message={confirm.action === 'suspend' ? `${confirm.user.name || confirm.user.uid} will no longer be able to sign in until the account is reactivated.` : `${confirm.user.name || confirm.user.uid} will be able to sign in again.`}
          confirmLabel={confirm.action === 'suspend' ? 'Suspend account' : 'Reactivate'} danger={confirm.action === 'suspend'}
          reasonLabel={confirm.action === 'suspend' ? 'Reason (kept on the account record)' : undefined} busy={busy === 'user'} onConfirm={act} onCancel={() => setConfirm(null)} />
      ) : null}
    </Section>
  );
}
