/** Staff & access — the staff directory and the form that creates a staff account. */
import { useEffect, useState } from 'preact/hooks';
import { usersApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import DataTable from '../../components/DataTable';
import ModalDrawer from '../../components/ModalDrawer';
import { Busy, Field, Identity, Live, Pager, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { fmtDate, human, listOf, personName, pick, toNumber } from '../../lib/format';
import { useAction, useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

const STAFF_ROLES = ['sub_admin', 'content_manager', 'communication_officer', 'customer_care', 'supervisor'];
const PERMISSIONS = ['users', 'payments', 'payouts', 'stats_requests', 'match_centre', 'support', 'broadcasts', 'reports'];
const PAGE_SIZE = 15;
const EMPTY = { role: 'sub_admin', status: 'active', name: '', email: '', password: '', phone: '', state: '', city: '', permissions: [] as string[] };

/** The same rules the server applies, checked first so the form can explain what is missing. */
const passwordProblems = (password: string, email: string): string[] => {
  const problems: string[] = [];
  if (password.length < 10) problems.push('at least 10 characters');
  if (!/[A-Z]/.test(password)) problems.push('an uppercase letter');
  if (!/[a-z]/.test(password)) problems.push('a lowercase letter');
  if (!/[0-9]/.test(password)) problems.push('a number');
  if (!/[^A-Za-z0-9]/.test(password)) problems.push('a symbol');
  const local = email.split('@')[0].toLowerCase();
  if (local && password.toLowerCase().includes(local)) problems.push('must not contain the email name');
  return problems;
};

export default function Staff({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [showPassword, setShowPassword] = useState(false);
  const [removing, setRemoving] = useState<Dict | null>(null);
  const term = useDebounced(search.trim());
  const { busy, run } = useAction(toast);
  useEffect(() => { setPage(1); }, [term, role]);
  const { data, loading, error, reload } = useLoad(async (signal) => {
    const response = await usersApi.staff({ search: term, role, page, limit: PAGE_SIZE }, signal);
    return { rows: listOf<Dict>(response, ['staff', 'admins', 'sub_admins']), total: toNumber(response.total) };
  }, [term, role, page], active);

  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((current) => ({ ...current, [key]: value }));
  const problems = passwordProblems(form.password, form.email);
  const togglePermission = (name: string) => setForm((current) => ({ ...current, permissions: current.permissions.includes(name) ? current.permissions.filter((item) => item !== name) : [...current.permissions, name] }));

  const create = async (event: Event) => {
    event.preventDefault();
    if (problems.length) { toast(`The password needs ${problems.join(', ')}.`, 'warning', 7000); return; }
    const payload: Dict = { role: form.role, status: form.status, name: form.name.trim(), email: form.email.trim().toLowerCase(), password: form.password, phone: form.phone.trim(), state: form.state.trim(), city: form.city.trim() };
    if (form.permissions.length) payload.permissions = form.permissions;
    if (await run('create', () => usersApi.createStaff(payload), `${human(form.role)} account created for ${payload.name}.`)) { setForm(EMPTY); setCreating(false); setShowPassword(false); reload(); }
  };
  const remove = async () => {
    if (!removing) return;
    if (await run('remove', () => usersApi.deleteStaff(String(pick(removing, ['user_id', '_id']))), 'Staff account removed.')) { setRemoving(null); reload(); }
  };

  return (
    <Section title="Staff directory" icon="fa-user-shield" note="Sub-admins, content managers, communication officers, customer care and supervisors."
      actions={<><RefreshButton onClick={reload} busy={loading} /><button type="button" class="btn btn-primary btn-sm" onClick={() => setCreating(true)}><i class="fas fa-user-plus" aria-hidden="true"></i> New staff account</button></>}>
      <div class="toolbar">
        <div class="toolbar__search">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <input type="search" value={search} placeholder="Search staff by name, email or ID" aria-label="Search staff" onInput={(event) => setSearch(event.currentTarget.value)} />
        </div>
        <select class="ad-select" aria-label="Staff role" value={role} onChange={(event) => setRole(event.currentTarget.value)}>
          <option value="">All staff roles</option>
          {STAFF_ROLES.map((item) => <option key={item} value={item}>{human(item)}</option>)}
        </select>
      </div>
      <Live loading={loading} error={error} onRetry={reload} label="Loading staff…" hasData={!!data}>
        <DataTable<Dict> caption="Staff directory" tableClass="ad-table" rows={data?.rows ?? []} rowKey={(row) => String(pick(row, ['user_id', '_id']))}
          emptyIcon="fa-user-shield" emptyTitle="No staff accounts found" emptyHint="Create one with “New staff account”."
          columns={[
            { key: 'staff', header: 'Staff member', render: (row) => <Identity name={personName(row, 'Staff member')} sub={row.email} /> },
            { key: 'role', header: 'Role', render: (row) => <RoleBadge role={row.role} /> },
            { key: 'location', header: 'Location', render: (row) => [row.city || row.lga, row.state].filter(Boolean).join(', ') || '—' },
            { key: 'permissions', header: 'Permissions', render: (row) => (Array.isArray(row.permissions) && row.permissions.length ? row.permissions.map((item: string) => human(item)).join(', ') : 'Role default') },
            { key: 'created', className: 'nowrap', header: 'Created', render: (row) => fmtDate(row.created_at) },
            { key: 'status', className: 'nowrap', header: 'Status', render: (row) => <StatusBadge value={row.account_status || (row.is_active === false ? 'suspended' : 'active')} /> },
            { key: 'action', header: '', render: (row) => <button type="button" class="btn btn-danger btn-sm" onClick={() => setRemoving(row)}><i class="fas fa-trash" aria-hidden="true"></i> Remove</button> },
          ]} />
        <Pager page={page} pageSize={PAGE_SIZE} total={data?.total ?? 0} onPage={setPage} busy={loading} />
      </Live>

      {creating ? (
        <ModalDrawer title={<><i class="fas fa-user-plus" aria-hidden="true"></i> New staff account</>} onClose={() => setCreating(false)} width={640} dismissOnBackdrop={false}>
          <form onSubmit={create}>
            <div class="form-row">
              <Field id="st-role" label="Staff role" value={form.role} onChange={set('role')} options={STAFF_ROLES} />
              <Field id="st-status" label="Account status" value={form.status} onChange={set('status')} options={['active', 'pending', 'suspended', 'inactive']} />
              <Field id="st-name" label="Full name" value={form.name} onChange={set('name')} required maxLength={120} autoComplete="name" />
              <Field id="st-email" label="Email address" type="email" value={form.email} onChange={set('email')} required autoComplete="off" />
              <Field id="st-phone" label="Phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={30} />
              <Field id="st-state" label="State / region" value={form.state} onChange={set('state')} required maxLength={80} />
              <Field id="st-city" label="City / LGA" value={form.city} onChange={set('city')} maxLength={80} />
              <div class="form-group">
                <label for="st-password">Temporary password<span class="req" aria-hidden="true"> *</span></label>
                <div class="input-affix">
                  <input id="st-password" type={showPassword ? 'text' : 'password'} value={form.password} required autoComplete="new-password" onInput={(event) => set('password')(event.currentTarget.value)} />
                  <button type="button" class="input-affix__btn" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((on) => !on)}><i class={`fas ${showPassword ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true"></i></button>
                </div>
                <small class={`field-hint${form.password && problems.length ? ' field-hint--warn' : ''}`}>{form.password && !problems.length ? 'Password meets every rule.' : `Needs ${problems.join(', ') || '10+ characters with upper, lower, number and symbol'}.`}</small>
              </div>
            </div>
            <fieldset class="checks">
              <legend>Permissions (optional — leave empty for the role's default access)</legend>
              {PERMISSIONS.map((name) => (
                <label key={name} class="check"><input type="checkbox" checked={form.permissions.includes(name)} onChange={() => togglePermission(name)} /> {human(name)}</label>
              ))}
            </fieldset>
            <div class="btn-row btn-row--end">
              <button type="button" class="btn btn-outline" onClick={() => setCreating(false)} disabled={busy === 'create'}>Cancel</button>
              <button type="submit" class="btn btn-primary" disabled={busy === 'create'}><Busy busy={busy === 'create'} idle={<><i class="fas fa-user-plus" aria-hidden="true"></i> Create account</>}>Creating…</Busy></button>
            </div>
          </form>
        </ModalDrawer>
      ) : null}
      {removing ? (
        <ConfirmDialog title="Remove staff account" icon="fa-user-minus" danger message={`${personName(removing)} will lose access immediately. This cannot be undone.`}
          confirmLabel="Remove account" busy={busy === 'remove'} onConfirm={remove} onCancel={() => setRemoving(null)} />
      ) : null}
    </Section>
  );
}
