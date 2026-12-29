/** Tokens — balances in circulation by role, a wallet lookup with credit/debit, and the token ledger. */
import { useMemo, useState } from 'preact/hooks';
import { financeApi, messageOf, usersApi } from '../../api';
import DataTable from '../../components/DataTable';
import { Busy, Chips, CopyText, Field, KeyValues, Kpi, Live, RefreshButton, RoleBadge, Section, StatusBadge } from '../../components/ui';
import { downloadCsv, fmtCount, fmtDateTime, human, listOf, personName, pick, toNumber } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

const WALLET_ROLES = ['player', 'club', 'scout', 'dco', 'agent'];
const ICONS: Record<string, string> = { player: 'fa-person-running', club: 'fa-shield-halved', scout: 'fa-binoculars', dco: 'fa-clipboard-list', agent: 'fa-briefcase' };
type Kind = '' | 'credit' | 'debit';

export default function Tokens({ active }: { active: boolean }) {
  const { toast } = useAdmin();
  const [kind, setKind] = useState<Kind>('');
  const [role, setRole] = useState('player');
  const [lookup, setLookup] = useState('');
  const [found, setFound] = useState<Dict | null>(null);
  const [finding, setFinding] = useState(false);
  const [adjust, setAdjust] = useState<'credit' | 'debit'>('credit');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const { busy, run } = useAction(toast);

  const overview = useLoad<Dict>((signal) => financeApi.tokenOverview(signal), [], active);
  const history = useLoad<Dict[]>(async (signal) => listOf<Dict>(await financeApi.tokenHistory({ type: kind, limit: 300 }, signal), ['transactions', 'history']), [kind], active);
  const byRole = (overview.data?.by_role || {}) as Dict<Dict>;
  const rows = useMemo(() => history.data ?? [], [history.data]);
  const refresh = () => { overview.reload(); history.reload(); };

  const find = async (event: Event) => {
    event.preventDefault();
    if (!lookup.trim()) return;
    setFinding(true);
    try {
      const response = await usersApi.lookup(role, lookup.trim());
      setFound({ ...(response.entity || response.user || response), _role: role });
    } catch (error) {
      setFound(null);
      toast(messageOf(error, 'No account was found.'), 'error');
    } finally { setFinding(false); }
  };
  const apply = async (event: Event) => {
    event.preventDefault();
    if (!found) return;
    const value = Math.floor(Number(amount));
    if (!value || value <= 0) { toast('Enter a whole number of tokens greater than zero.', 'warning'); return; }
    if (!reason.trim()) { toast('Give a reason; it is recorded in the token ledger.', 'warning'); return; }
    const done = await run('adjust', () => financeApi.adjustTokens(adjust, { user_id: String(found.uid), user_type: String(found._role), amount: value, reason: reason.trim() }), `${fmtCount(value)} tokens ${adjust === 'credit' ? 'credited to' : 'debited from'} ${personName(found)}.`);
    if (done) {
      setFound({ ...found, token_balance: Math.max(0, toNumber(found.token_balance) + (adjust === 'credit' ? value : -value)) });
      setAmount(''); setReason(''); refresh();
    }
  };

  const txAmount = (row: Dict) => toNumber(pick(row, ['tokens', 'amount', 'token_amount'], 0));
  const txUser = (row: Dict) => String(pick(row, ['user_id', 'unique_id', 'player_id', 'club_id', 'dco_id', 'scout_id', 'agent_id']));
  const exportCsv = () => downloadCsv(`token-ledger-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Date', (row) => row.created_at], ['Account', txUser], ['Role', (row) => row.user_type || row.role], ['Type', (row) => row.type], ['Tokens', txAmount],
    ['Balance after', (row) => pick(row, ['balance_after', 'new_balance'])], ['Reason', (row) => pick(row, ['reason', 'description', 'note'])], ['Reference', (row) => pick(row, ['tx_ref', 'reference'])], ['Status', (row) => row.status],
  ], rows);

  return (
    <div class="stack">
      <Live loading={overview.loading} error={overview.error} onRetry={overview.reload} label="Loading token totals…" hasData={!!overview.data}>
        <div class="kpi-grid">
          <Kpi label="Tokens in circulation" value={fmtCount(overview.data?.total_tokens_in_circulation)} icon="fa-coins" tone="gold" hint={`${fmtCount(overview.data?.wallet_count)} wallets`} />
          {WALLET_ROLES.map((item) => <Kpi key={item} label={`${human(item)} tokens`} value={fmtCount(byRole[item]?.balance)} icon={ICONS[item]} tone="blue" hint={`${fmtCount(byRole[item]?.wallets)} wallets`} />)}
        </div>
      </Live>

      <Section title="Wallet lookup and adjustment" icon="fa-wallet" note="Find an account, check its balance, then credit or debit tokens. Every adjustment is written to the ledger and the user is notified.">
        <form class="toolbar" onSubmit={find}>
          <select class="ad-select" aria-label="Account role" value={role} onChange={(event) => { setRole(event.currentTarget.value); setFound(null); }}>
            {WALLET_ROLES.map((item) => <option key={item} value={item}>{human(item)}</option>)}
          </select>
          <div class="toolbar__search">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" value={lookup} placeholder="Account ID, email or name" aria-label="Find account" onInput={(event) => setLookup(event.currentTarget.value)} />
          </div>
          <button type="submit" class="btn btn-primary btn-sm" disabled={finding || !lookup.trim()}><Busy busy={finding} idle="Find account">Searching…</Busy></button>
        </form>
        {found ? (
          <div class="panel">
            <div class="sheet-head">
              <div><h4 class="sheet-head__name">{personName(found)}</h4><div class="sheet-head__meta"><RoleBadge role={found._role} /> <CopyText value={String(found.uid)} label="Copy account ID" /></div></div>
              <div class="balance"><span>{fmtCount(found.token_balance)}</span><small>tokens</small></div>
            </div>
            <KeyValues columns={3} items={[['Email', found.email], ['Status', found.is_active === false ? 'Suspended' : 'Active'], ['Level', human(pick(found, ['player_level', 'club_level', 'level']))]]} />
            <form onSubmit={apply}>
              <div class="form-row form-row--3">
                <Field id="tk-kind" label="Adjustment" value={adjust} onChange={(value) => setAdjust(value as 'credit' | 'debit')} options={[{ value: 'credit', label: 'Credit (add)' }, { value: 'debit', label: 'Debit (remove)' }]} />
                <Field id="tk-amount" label="Tokens" type="number" min={1} step={1} inputMode="numeric" value={amount} onChange={setAmount} required />
                <Field id="tk-reason" label="Reason" value={reason} onChange={setReason} required maxLength={200} />
              </div>
              <div class="btn-row"><button type="submit" class={`btn btn-sm ${adjust === 'debit' ? 'btn-danger' : 'btn-primary'}`} disabled={busy === 'adjust'}><Busy busy={busy === 'adjust'} idle={adjust === 'credit' ? 'Credit tokens' : 'Debit tokens'} /></button></div>
            </form>
          </div>
        ) : null}
      </Section>

      <Section title="Token ledger" icon="fa-list" note="Most recent token purchases, credits, debits and spends."
        actions={<><RefreshButton onClick={refresh} busy={history.loading} /><button type="button" class="btn btn-outline btn-sm" disabled={!rows.length} onClick={exportCsv}><i class="fas fa-file-csv" aria-hidden="true"></i> Export CSV</button></>}>
        <Chips<Kind> label="Ledger entry type" active={kind} onChange={setKind} items={[{ id: '', label: 'All entries' }, { id: 'credit', label: 'Credits' }, { id: 'debit', label: 'Debits' }]} />
        <Live loading={history.loading} error={history.error} onRetry={history.reload} label="Loading ledger…" hasData={!!history.data}>
          <DataTable<Dict> caption="Token ledger" tableClass="ad-table" rows={rows} pageSize={20} resetKey={kind} rowKey={(row, index) => String(row._id || index)}
            emptyIcon="fa-coins" emptyTitle="No ledger entries yet"
            columns={[
              { key: 'date', className: 'nowrap', header: 'Date', render: (row) => fmtDateTime(row.created_at) },
              { key: 'account', header: 'Account', render: (row) => (txUser(row) ? <span class="ad-mono">{txUser(row)}</span> : '—') },
              { key: 'role', header: 'Role', render: (row) => <RoleBadge role={row.user_type || row.role} /> },
              { key: 'type', header: 'Type', render: (row) => <StatusBadge value={row.type || 'entry'} /> },
              { key: 'tokens', className: 'nowrap', header: 'Tokens', render: (row) => <strong>{fmtCount(txAmount(row))}</strong> },
              { key: 'reason', header: 'Reason', render: (row) => String(pick(row, ['reason', 'description', 'note', 'plan'], '—')) },
              { key: 'status', className: 'nowrap', header: 'Status', render: (row) => (row.status ? <StatusBadge value={row.status} /> : '—') },
            ]} />
        </Live>
      </Section>
    </div>
  );
}
