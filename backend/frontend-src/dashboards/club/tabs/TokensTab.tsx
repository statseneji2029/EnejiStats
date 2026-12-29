/** TokensTab — subscription entry point, token wallet, live package price list and the transaction ledger. */
import { useMemo, useState } from 'preact/hooks';
import DataTable, { type Column } from '../components/DataTable';
import EmptyState from '../components/EmptyState';
import PendingPayments from '../components/PendingPayments';
import { fmtDate, formatMoney } from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import type { TokenPackage, Transaction } from '../types';

const TOKEN_USES: Array<[icon: string, title: string, description: string]> = [
  ['fa-satellite-dish', 'Club Stats Tracking', 'Have a data collection officer record your club\'s match statistics'],
  ['fa-users', 'Player Stats Tracking', 'Add individual tracking for the players you select'],
  ['fa-handshake', 'Match Requests', 'Agree tracked fixtures with other registered clubs'],
];

const txDate = (t: Transaction) => t.date || t.created_at || t.timestamp;
const txAmount = (t: Transaction) => t.tokens ?? t.amount ?? 0;
/** Tokens leaving the wallet: reserved, spent or used up. */
const DEBIT_TYPES = ['debit', 'consume', 'consumed', 'spend', 'spent', 'usage', 'deduction', 'deduct', 'lock', 'reserve', 'charge', 'purchase_usage'];
/** Tokens coming in: bought, granted, refunded or released. */
const CREDIT_TYPES = ['credit', 'topup', 'top_up', 'token_topup', 'token_credit', 'purchase', 'refund', 'release', 'bonus', 'grant', 'reward', 'subscription'];
const txSize = (t: Transaction) => Math.abs(Number(String(txAmount(t)).replace(/[^\d.-]/g, '')) || 0);
/** The transaction type decides the direction; the stored number is only a size (debits are stored as positive amounts). */
const isCredit = (t: Transaction) => {
  const type = String(t.type || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (DEBIT_TYPES.includes(type)) return false;
  if (CREDIT_TYPES.includes(type)) return true;
  return !String(txAmount(t)).trim().startsWith('-') && Number(txAmount(t)) > 0;
};
const txSigned = (t: Transaction) => (txSize(t) ? `${isCredit(t) ? '+' : '−'}${txSize(t)}` : '0');

const TX_COLUMNS: Column<Transaction>[] = [
  { key: 'date', header: 'Date', style: 'white-space:nowrap;', render: (t) => fmtDate(txDate(t)) },
  { key: 'type', header: 'Type', render: (t) => String(t.type || '—').replace(/_/g, ' ').toUpperCase() },
  { key: 'description', header: 'Description', render: (t) => t.description || '—' },
  { key: 'amount', header: 'Tokens', className: (t) => (isCredit(t) ? 'token-credit' : 'token-debit'), render: (t) => txSigned(t) },
  { key: 'status', header: 'Status', render: (t) => (t.status ? <span class={`badge ${t.status === 'completed' ? 'badge-green' : ['pending', 'locked'].includes(String(t.status)) ? 'badge-yellow' : 'badge-blue'}`}>{t.status}</span> : '—') },
];

export default function TokensTab() {
  const { data, openWizard, failed, reload, toast } = useDashboard();
  const { tokens, tokenPackages, transactions } = data;
  const [selected, setSelected] = useState<TokenPackage | null>(null);
  const [type, setType] = useState('all');
  const balance = tokens.balance ?? 0;
  const locked = tokens.locked ?? 0;
  const costs = tokens.stats_request_costs || null;

  const types = useMemo(() => [...new Set(transactions.map((t) => String(t.type || '')).filter(Boolean))], [transactions]);
  const visible = useMemo(() => transactions.filter((t) => type === 'all' || t.type === type), [transactions, type]);

  return (
    <div>
      {/* Payments started and not finished: continue or cancel them here. */}
      <PendingPayments onResume={openWizard} toast={toast} onChanged={() => { void reload(['tokens', 'transactions', 'notifications']); }} />
      <div class="pw-sub-card">
        <div class="pw-sub-card-title"><i class="fas fa-crown" aria-hidden="true"></i> Club Subscription Plans</div>
        <div class="pw-sub-card-desc">Get a club subscription for premium features, verified badge, and priority placement.</div>
        <button type="button" class="btn btn-white" onClick={() => openWizard('SUBSCRIPTION')}><i class="fas fa-crown" aria-hidden="true"></i> View Subscription Plans</button>
      </div>

      {failed.includes('tokens') ? <div class="card"><EmptyState tone="error" compact title="Your token balance could not be loaded" onRetry={() => { void reload(['tokens']); }} /></div> : (
        <div class="token-balance-card">
          <div class="token-balance-amount">{balance}</div>
          <div class="token-balance-label">Token Balance</div>
          <div style="font-size:.82rem;opacity:.85;margin-top:2px;">Available: {balance}{locked > 0 ? <> · <i class="fas fa-lock" aria-hidden="true"></i> Reserved for pending requests: {locked}</> : null}</div>
          {tokens.expiry_date ? <div style="font-size:.72rem;opacity:.75;margin-top:2px;">Valid until {fmtDate(tokens.expiry_date)}</div> : null}
          <button type="button" class="btn btn-gold" style="margin-top:.65rem;" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-plus" aria-hidden="true"></i> Top Up Tokens</button>
        </div>
      )}

      <div class="card">
        <div class="card-title"><i class="fas fa-coins" aria-hidden="true"></i> What Tokens Are Used For</div>
        <div class="token-uses">
          {TOKEN_USES.map(([icon, title, description]) => (
            <div key={title} class="token-use">
              <div class="token-use__icon"><i class={`fas ${icon}`} aria-hidden="true"></i></div>
              <div class="token-use__title">{title}</div>
              <div class="token-use__text">{description}</div>
            </div>
          ))}
        </div>
        {costs ? (
          <dl class="kv-grid token-costs">
            <dt class="kv-k">Club stats only</dt><dd class="kv-v">{costs.club_only ?? '—'} tokens</dd>
            <dt class="kv-k">Each selected player</dt><dd class="kv-v">{costs.player_only ?? '—'} tokens</dd>
            <dt class="kv-k">Club + one player</dt><dd class="kv-v">{costs.club_and_players ?? '—'} tokens</dd>
          </dl>
        ) : null}
      </div>

      <div class="card">
        <div class="card-title"><i class="fas fa-shopping-cart" aria-hidden="true"></i> Purchase Tokens</div>
        {tokenPackages.length ? (
          <div class="token-packages">
            {tokenPackages.map((pkg) => (
              <button type="button" key={pkg.tokens} class={`token-pkg${selected?.tokens === pkg.tokens ? ' selected' : ''}`} aria-pressed={selected?.tokens === pkg.tokens} onClick={() => setSelected(pkg)}>
                <div class="pkg-tokens">{pkg.tokens}</div>
                <div class="pkg-unit">Token{pkg.tokens > 1 ? 's' : ''}{pkg.label ? ` · ${pkg.label}` : ''}</div>
                <div class="pkg-price">{formatMoney(pkg.price ?? pkg.amount ?? 0)}</div>
                {pkg.bonus ? <div class="pkg-bonus">{pkg.bonus}</div> : null}
              </button>
            ))}
          </div>
        ) : (
          <EmptyState compact tone={failed.includes('tokenCosts') ? 'error' : 'empty'} icon="fa-tags"
            title={failed.includes('tokenCosts') ? 'Token prices could not be loaded' : 'No token packages are available right now'}
            hint="Prices are set by the platform and shown here as soon as they are available."
            onRetry={() => { void reload(['tokenCosts']); }} />
        )}
        <div style="margin-top:.75rem;">
          {selected ? <div style="font-size:.85rem;font-weight:700;margin-bottom:.5rem;">Selected: <strong>{selected.tokens} tokens</strong> — {formatMoney(selected.price ?? selected.amount ?? 0)}</div> : null}
          <button type="button" class="btn btn-primary btn-block" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-university" aria-hidden="true"></i> Buy Tokens via Bank Transfer</button>
          <button type="button" class="btn btn-warn-outline btn-block" style="margin-top:.5rem;" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-wallet" aria-hidden="true"></i> Choose Payment Method</button>
        </div>
      </div>

      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-receipt" aria-hidden="true"></i> Transaction History</span>
          {types.length > 1 ? (
            <select class="cd-select" aria-label="Transaction type" value={type} onChange={(event) => setType(event.currentTarget.value)}>
              <option value="all">All Types</option>
              {types.map((item) => <option key={item} value={item}>{item.replace(/_/g, ' ')}</option>)}
            </select>
          ) : null}
        </div>
        {failed.includes('transactions') && !transactions.length
          ? <EmptyState tone="error" title="Transactions could not be loaded" onRetry={() => { void reload(['transactions']); }} />
          : <DataTable caption="Token transactions" columns={TX_COLUMNS} rows={visible} pageSize={10} resetKey={type} tableClass="cd-table"
              rowKey={(t, index) => String(t._id || t.id || t.reference || index)} emptyIcon="fa-receipt" emptyTitle="No transactions yet" />}
      </div>
    </div>
  );
}
