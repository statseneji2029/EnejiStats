/** Finance & Activity — tokens, earnings and payouts, and everything the officer has submitted. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { apiCall, financeApi } from '../api';
import DataTable, { type Column } from '../components/DataTable';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import ModalDrawer from '../components/ModalDrawer';
import SubTabs from '../components/SubTabs';
import { errorText, formatDate, formatDateTime, naira, text, titleCase, uid as newId } from '../lib/format';
import { useDco } from '../state/useDco';
import { useLoad } from '../state/useLoad';
import type { Dict, Submission, TokenPackage } from '../types';

type View = 'tokens' | 'earnings' | 'activity';
const statusTone = (status: string): string =>
  /approved|completed|paid|verified|success/.test(status) ? 'badge-green' : /reject|declin|fail|cancel/.test(status) ? 'badge-red' : 'badge-yellow';
const statusLabel = (status: string): string => titleCase(status === 'pending_approval' ? 'awaiting approval' : status || 'pending');

/* ── Tokens ─────────────────────────────────────────────────── */
/** A purchase that was started and not finished, as GET /api/payment/intents/open returns it. */
interface OpenPurchase { reference: string; record_id: string; plan: string; amount: number; tokens: number; item: string; stage: string; stage_label: string; can_resume: boolean; can_cancel: boolean; created_at: string; closes_at: string; }

const cancelPurchase = (reference: string) => apiCall<Dict>(`/api/payment/intents/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });
const timeLeft = (iso: string): string => {
  const minutes = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `in ${hours} h ${minutes % 60} min` : `in ${Math.floor(hours / 24)} d ${hours % 24} h`;
};

/**
 * Purchases started and not finished. Each one can be continued (back to the bank details and
 * the receipt upload) or cancelled completely — the server then removes the purchase, its
 * history line and its notifications, also from the administrators' register. A purchase left
 * without a receipt is cancelled automatically when its window closes.
 */
function OpenPurchases({ rows, onContinue, onChanged }: { rows: OpenPurchase[]; onContinue: (row: OpenPurchase) => void; onChanged: () => void }) {
  const { toast } = useDco();
  const [asking, setAsking] = useState('');
  const [busy, setBusy] = useState('');
  if (!rows.length) return null;
  const cancel = async (row: OpenPurchase) => {
    setBusy(row.reference);
    try { await cancelPurchase(row.reference); toast('Purchase cancelled. Nothing was charged.', 'success'); onChanged(); }
    catch (failure) { toast(errorText(failure, 'The purchase could not be cancelled.'), 'error'); onChanged(); }
    finally { setBusy(''); setAsking(''); }
  };
  return (
    <div class="card" style="border-left:4px solid #d97706;">
      <div class="card-title"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Purchases in progress <span class="badge badge-yellow">{rows.length}</span></div>
      <p class="dc-muted" style="margin-bottom:.75rem;">Continue a purchase you started, or cancel it to remove it completely.</p>
      {rows.map((row) => {
        const review = row.stage !== 'awaiting_payment';
        return (
          <div key={row.reference} style="display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap;padding:.7rem 0;border-top:1px solid var(--border,#e2e8f0);">
            <div style="flex:1 1 240px;min-width:0;">
              <div><strong>{naira(row.amount)}</strong> · {row.item} <span class={`badge ${review ? 'badge-blue' : 'badge-yellow'}`}>{row.stage_label}</span></div>
              <div class="dc-muted dc-mono" style="font-size:.74rem;overflow-wrap:anywhere;">{row.reference} · started {formatDateTime(row.created_at)}</div>
              <div class="dc-muted" style="font-size:.74rem;">{review ? 'Your receipt is with the admin team. Tokens are added once the payment is confirmed.' : row.closes_at ? `Cancelled automatically ${timeLeft(row.closes_at)} if no receipt is uploaded.` : ''}</div>
            </div>
            {review ? null : asking === row.reference ? (
              <div class="btn-row" role="group" aria-label={`Cancel purchase ${row.reference}`}>
                <button type="button" class="btn btn-sm btn-danger" disabled={busy === row.reference} onClick={() => { void cancel(row); }}>{busy === row.reference ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Cancelling…</> : 'Yes, cancel it'}</button>
                <button type="button" class="btn btn-sm btn-outline" disabled={busy === row.reference} onClick={() => setAsking('')}>Keep it</button>
              </div>
            ) : (
              <div class="btn-row">
                {row.can_resume ? <button type="button" class="btn btn-sm btn-primary" disabled={!!busy} onClick={() => onContinue(row)}><i class="fas fa-play" aria-hidden="true"></i> Continue &amp; upload receipt</button> : null}
                {row.can_cancel ? <button type="button" class="btn btn-sm btn-outline" disabled={!!busy} onClick={() => setAsking(row.reference)}><i class="fas fa-xmark" aria-hidden="true"></i> Cancel purchase</button> : null}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function PurchaseDialog({ pkg, bank, resume, onClose, onDone }: { pkg: TokenPackage; bank: Dict; resume?: OpenPurchase | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useDco();
  const [intent, setIntent] = useState<Dict | null>(resume ? { intent_id: resume.record_id, reference: resume.reference } : null);
  const [error, setError] = useState('');
  const [reference, setReference] = useState(resume ? resume.reference : '');
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (resume) return undefined;                 // continuing: the purchase already exists
    let live = true;
    financeApi.purchaseIntent(pkg.key)
      .then((result) => { if (live) { setIntent(result); setReference(text(result.reference)); } })
      .catch((failure) => { if (live) setError(errorText(failure, 'The purchase could not be started.')); });
    return () => { live = false; };
  }, [pkg.key]);

  /* Closing with the purchase still open never leaves it dangling silently: the officer decides. */
  const requestClose = () => { if (busy) return; if (intent && !error) setLeaving(true); else onClose(); };
  const cancelAndClose = async () => {
    if (!intent) { onClose(); return; }
    setBusy(true);
    try { await cancelPurchase(text(intent.reference)); toast('Purchase cancelled. Nothing was charged.', 'success'); onClose(); }
    catch (failure) { toast(errorText(failure, 'The purchase could not be cancelled.'), 'error'); }
    finally { setBusy(false); }
  };

  const details = Object.entries((intent?.bank_details as Dict) ?? bank ?? {}).filter(([, value]) => text(value));
  const pickProof = (event: Event) => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (file && !/^(image\/(jpeg|png)|application\/pdf)$/.test(file.type)) { toast('Upload a JPG, PNG or PDF receipt.', 'warning'); return; }
    if (file && file.size > 10 * 1024 * 1024) { toast('The receipt must be 10 MB or smaller.', 'warning'); return; }
    setProof(file);
  };
  const submit = async (event: Event) => {
    event.preventDefault();
    if (busy || !intent) return;
    if (!reference.trim()) { toast('Enter the transfer reference.', 'warning'); return; }
    if (!proof) { toast('Attach your payment receipt.', 'warning'); return; }
    setBusy(true);
    try {
      await financeApi.purchase(pkg.key, reference.trim(), text(intent.intent_id), proof);
      toast('Receipt submitted. Your tokens are added once the admin confirms the payment.', 'success', 7000);
      onDone();
    } catch (failure) { toast(errorText(failure, 'The receipt could not be submitted.'), 'error'); } finally { setBusy(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-university" aria-hidden="true"></i> Buy {pkg.total_tokens} Token{pkg.total_tokens === 1 ? '' : 's'}</>} onClose={requestClose} width={520} dismissOnBackdrop={false}>
      {error ? <EmptyState tone="error" compact title={error} /> : !intent ? <EnejiLoader variant="inline" label="Preparing your purchase…" /> : leaving ? (
        <div style="text-align:center;padding:.5rem 0 1rem;">
          <p style="font-weight:800;font-size:1rem;margin-bottom:.4rem;">This purchase is not finished</p>
          <p class="dc-muted" style="margin-bottom:1rem;">Reference <span class="dc-mono">{text(intent.reference)}</span>. If you have already made the transfer, keep it and upload your receipt. If you will not pay, cancel it so it is removed completely.</p>
          <div style="display:flex;flex-direction:column;gap:.5rem;max-width:320px;margin:0 auto;">
            <button type="button" class="btn btn-primary" disabled={busy} onClick={() => setLeaving(false)}><i class="fas fa-arrow-left" aria-hidden="true"></i> Continue purchase</button>
            <button type="button" class="btn btn-outline" disabled={busy} onClick={() => { toast('Your purchase is saved. Continue or cancel it any time under Purchases in progress.', 'info'); onClose(); }}><i class="fas fa-clock" aria-hidden="true"></i> Finish later</button>
            <button type="button" class="btn btn-outline" style="color:#b91c1c;" disabled={busy} onClick={() => { void cancelAndClose(); }}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Cancelling…</> : <><i class="fas fa-trash" aria-hidden="true"></i> Cancel purchase</>}</button>
          </div>
          <p class="dc-muted" style="margin-top:.9rem;font-size:.74rem;">A purchase left without a receipt is cancelled automatically after 48 hours.</p>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> Transfer <strong>{naira(pkg.price)}</strong> to the account below, then upload the receipt.</p>
          {details.length ? (
            <dl class="kv-grid">
              {details.map(([key, value]) => [<dt class="kv-k" key={`${key}-k`}>{titleCase(key)}</dt>, <dd class="kv-v" key={`${key}-v`}>{String(value)}</dd>])}
              <dt class="kv-k">Payment reference</dt><dd class="kv-v dc-mono">{text(intent.reference)}</dd>
            </dl>
          ) : <EmptyState compact tone="error" title="Bank details are not available" hint="Contact support before making a transfer." />}
          <div class="form-group"><label for="dc-buy-ref">Transfer reference</label><input id="dc-buy-ref" value={reference} maxLength={80} onInput={(event) => setReference(event.currentTarget.value)} required /></div>
          <div class="form-group"><label for="dc-buy-proof">Payment receipt (JPG, PNG or PDF · up to 10 MB)</label><input id="dc-buy-proof" type="file" accept="image/jpeg,image/png,application/pdf" onChange={pickProof} required /></div>
          <div class="btn-row">
            <button type="button" class="btn btn-outline" onClick={requestClose} disabled={busy}>Cancel</button>
            <button type="submit" class="btn btn-primary" disabled={busy || !details.length}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Submitting…</> : 'Submit receipt'}</button>
          </div>
        </form>
      )}
    </ModalDrawer>
  );
}

const TX_COLUMNS: Column<Dict>[] = [
  { key: 'date', header: 'Date', render: (t) => formatDateTime(t.date || t.created_at) || '—' },
  { key: 'activity', header: 'Activity', render: (t) => text(t.activity || t.description || t.reason) || titleCase(t.type) || '—' },
  { key: 'ref', header: 'Reference', render: (t) => <span class="dc-mono">{text(t.reference) || '—'}</span> },
  { key: 'tokens', header: 'Tokens', render: (t) => { const n = Number(t.tokens ?? t.amount_tokens ?? 0); return <span class={n < 0 ? 'token-debit' : 'token-credit'}>{t.type === 'purchase' && !n ? `${t.requested_tokens ?? 0} requested` : n}</span>; } },
  { key: 'amount', header: 'Amount', render: (t) => (t.amount ? naira(t.amount) : '—') },
  { key: 'status', header: 'Status', render: (t) => <span class={`badge ${statusTone(text(t.status).toLowerCase())}`}>{statusLabel(text(t.status).toLowerCase())}</span> },
];

function Tokens() {
  const { uid, reload, toast } = useDco();
  const info = useLoad((signal) => financeApi.tokenInfo(signal), []);
  const history = useLoad((signal) => financeApi.transactions(uid, 1, signal).then(async (first) => {
    // The history table pages locally, so every page is fetched once.
    const items = [...(first.items ?? [])];
    for (let page = 2; page <= Math.min(first.totalPages ?? 1, 20); page += 1) items.push(...((await financeApi.transactions(uid, page, signal)).items ?? []));
    return items;
  }), [uid]);
  const [buying, setBuying] = useState<TokenPackage | null>(null);
  const [resuming, setResuming] = useState<OpenPurchase | null>(null);
  const open = useLoad((signal) => apiCall<{ intents?: OpenPurchase[] }>('/api/payment/intents/open', { signal }).then((data) => data.intents ?? []), [uid]);
  const packages = info.data?.packages ?? [];
  const closeDialog = () => { setBuying(null); setResuming(null); open.reload(); history.reload(); };
  const continuePurchase = (row: OpenPurchase) => {
    const pkg = packages.find((item) => item.key === row.plan);
    if (!pkg) { toast('This token package is no longer on sale. Cancel the purchase and choose another package.', 'warning'); return; }
    setResuming(row); setBuying(pkg);
  };

  if (info.loading && !info.data) return <EnejiLoader label="Loading tokens…" />;
  if (info.error && !info.data) return <div class="card"><EmptyState tone="error" title="Tokens could not be loaded" onRetry={info.reload} /></div>;
  return (
    <div>
      {buying ? <PurchaseDialog key={resuming?.reference || buying.key} pkg={buying} resume={resuming} bank={info.data?.bank_details ?? {}} onClose={closeDialog} onDone={() => { closeDialog(); info.reload(); void reload(['metrics']); }} /> : null}
      <OpenPurchases rows={open.data ?? []} onContinue={continuePurchase} onChanged={() => { open.reload(); history.reload(); }} />
      <div class="token-balance-card">
        <div class="token-balance-amount">{info.data?.balance ?? 0}</div>
        <div class="token-balance-label">Token Balance</div>
        {info.data?.expiry ? <div style="font-size:.72rem;opacity:.75;margin-top:2px;">Valid until {formatDate(info.data.expiry)}</div> : null}
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-shopping-cart" aria-hidden="true"></i> Purchase Tokens</div>
        <p class="dc-muted" style="margin-bottom:.75rem;">Tokens are used when you register a player or club, or update a player's bio. Choose a package to pay by bank transfer.</p>
        {packages.length ? (
          <div class="token-packages">
            {packages.map((pkg) => (
              <button type="button" key={pkg.key} class="token-pkg" onClick={() => setBuying(pkg)} aria-label={`Buy ${pkg.total_tokens} tokens for ${naira(pkg.price)}`}>
                <div class="pkg-tokens">{pkg.tokens}</div>
                <div class="pkg-unit">Token{pkg.tokens > 1 ? 's' : ''}{pkg.label ? ` · ${pkg.label}` : ''}</div>
                <div class="pkg-price">{naira(pkg.price)}</div>
                {pkg.bonus_tokens ? <div class="pkg-bonus">+{pkg.bonus_tokens} bonus</div> : null}
              </button>
            ))}
          </div>
        ) : <EmptyState compact icon="fa-tags" title="No token packages are available right now" hint="Packages are set by the platform and appear here as soon as they are available." />}
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-receipt" aria-hidden="true"></i> Token History</div>
        {history.error && !history.data ? <EmptyState tone="error" title="Token history could not be loaded" onRetry={history.reload} />
          : history.loading && !history.data ? <EnejiLoader variant="inline" label="Loading history…" />
          : <DataTable caption="Token transactions" columns={TX_COLUMNS} rows={history.data ?? []} pageSize={10} tableClass="dc-table"
              rowKey={(t, index) => String(t.id || t._id || t.reference || index)} emptyIcon="fa-receipt" emptyTitle="No token transactions yet" />}
      </div>
    </div>
  );
}

/* ── Earnings & payouts ─────────────────────────────────────── */
const ACTIVITY_COLUMNS: Column<Dict>[] = [
  { key: 'date', header: 'Date', render: (a) => formatDate(a.date) || '—' },
  { key: 'match', header: 'Match', render: (a) => text(a.match).replace(/^vs$/, '') || '—' },
  { key: 'entity', header: 'Tracked', render: (a) => text(a.entity) || '—' },
  { key: 'category', header: 'Category', render: (a) => titleCase(a.category) || '—' },
  { key: 'amount', header: 'Amount', render: (a) => naira(a.amount) },
  { key: 'status', header: 'Status', render: (a) => <span class={`badge ${statusTone(text(a.status).toLowerCase())}`}>{statusLabel(text(a.status).toLowerCase())}</span> },
];
const PAYOUT_COLUMNS: Column<Dict>[] = [
  { key: 'date', header: 'Requested', render: (p) => formatDateTime(p.created_at) || '—' },
  { key: 'ref', header: 'Reference', render: (p) => <span class="dc-mono">{text(p.reference) || '—'}</span> },
  { key: 'amount', header: 'Amount', render: (p) => naira(p.amount) },
  { key: 'account', header: 'Account', render: (p) => [text(p.bank_name), text(p.account_number)].filter(Boolean).join(' · ') || '—' },
  { key: 'status', header: 'Status', render: (p) => <span class={`badge ${statusTone(text(p.status).toLowerCase())}`}>{statusLabel(text(p.status).toLowerCase())}</span> },
];

function Earnings({ active }: { active: boolean }) {
  const { uid, toast, goTab } = useDco();
  const earnings = useLoad((signal) => financeApi.earnings(uid, signal), [uid]);
  const payouts = useLoad((signal) => financeApi.payouts(uid, signal), [uid]);
  const account = useLoad((signal) => financeApi.withdrawalAccount(uid, signal), [uid]);
  // A bank account saved on the Account tab counts here straight away.
  useEffect(() => { if (active) account.reload(); }, [active]);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newId);

  if (earnings.loading && !earnings.data) return <EnejiLoader label="Loading earnings…" />;
  if (earnings.error && !earnings.data) return <div class="card"><EmptyState tone="error" title="Earnings could not be loaded" onRetry={earnings.reload} /></div>;
  const data = earnings.data ?? {};
  const requested = (payouts.data?.requests ?? []).filter((p) => /pending|processing/.test(text(p.status).toLowerCase())).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const available = Math.max(0, (Number(data.available_amount) || 0) - requested);
  const hasAccount = !!text(account.data?.account_number);
  const rates = Object.entries((data.rates as Dict) ?? {});

  const request = async (event: Event) => {
    event.preventDefault();
    const value = Number(amount);
    if (busy) return;
    if (!Number.isFinite(value) || value <= 0) { toast('Enter the amount you want to withdraw.', 'warning'); return; }
    if (value > available) { toast(`You can request up to ${naira(available)}.`, 'warning'); return; }
    setBusy(true);
    try {
      const result = await financeApi.requestPayout(uid, value, key);
      toast(`Payout requested. Reference ${text(result.reference)}.`, 'success', 7000);
      setAmount(''); setKey(newId()); payouts.reload(); earnings.reload();
    } catch (error) { toast(errorText(error, 'The payout could not be requested.'), 'error'); } finally { setBusy(false); }
  };

  return (
    <div>
      <div class="metrics-grid dc-metrics">
        <div class="metric-card"><div class="metric-val">{naira(data.total_earnings)}</div><div class="metric-lbl">Total earned</div></div>
        <div class="metric-card"><div class="metric-val">{naira(available)}</div><div class="metric-lbl">Available to withdraw</div></div>
        <div class="metric-card"><div class="metric-val">{naira(requested)}</div><div class="metric-lbl">Payouts in progress</div></div>
        <div class="metric-card"><div class="metric-val">{naira(data.paid_amount)}</div><div class="metric-lbl">Paid out</div></div>
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-money-bill-transfer" aria-hidden="true"></i> Request a Payout</div>
        {account.error ? <EmptyState tone="error" compact title="Your withdrawal account could not be loaded" onRetry={account.reload} />
          : !hasAccount ? <EmptyState compact icon="fa-building-columns" title="No withdrawal account on file" hint="Add your bank account before requesting a payout."><button type="button" class="btn btn-sm btn-outline" style="margin-top:.5rem;" onClick={() => goTab('account', 'bank')}>Add bank account</button></EmptyState>
          : (
            <form onSubmit={request} noValidate>
              <dl class="kv-grid"><dt class="kv-k">Bank</dt><dd class="kv-v">{text(account.data?.bank_name) || '—'}</dd><dt class="kv-k">Account</dt><dd class="kv-v dc-mono">{text(account.data?.account_number)}</dd><dt class="kv-k">Name</dt><dd class="kv-v">{text(account.data?.account_name) || '—'}</dd></dl>
              <div class="form-row">
                <div class="form-group"><label for="dc-payout-amount">Amount (₦) — up to {naira(available)}</label><input id="dc-payout-amount" type="number" inputMode="decimal" min="1" max={available} step="0.01" value={amount} onInput={(event) => setAmount(event.currentTarget.value)} /></div>
              </div>
              <button type="submit" class="btn btn-primary" disabled={busy || available <= 0}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Requesting…</> : 'Request payout'}</button>
            </form>
          )}
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-list-check" aria-hidden="true"></i> Earning Activity {data.tier ? <span class="badge badge-blue">Tier {String(data.tier)}</span> : null}</div>
        <DataTable caption="Earning activity" columns={ACTIVITY_COLUMNS} rows={(data.activities as Dict[]) ?? []} pageSize={10} tableClass="dc-table"
          rowKey={(_a, index) => index} emptyIcon="fa-sack-dollar" emptyTitle="No earnings yet" emptyHint="Approved submissions appear here with the amount earned." />
        {rates.length ? <p class="dc-muted" style="margin-top:.75rem;">Your rates: {rates.map(([name, value]) => `${titleCase(name)} ${naira(value)}`).join(' · ')}</p> : null}
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> Payout History</div>
        {payouts.error && !payouts.data ? <EmptyState tone="error" title="Payouts could not be loaded" onRetry={payouts.reload} />
          : <DataTable caption="Payout requests" columns={PAYOUT_COLUMNS} rows={payouts.data?.requests ?? []} pageSize={10} tableClass="dc-table"
              rowKey={(p, index) => String(p._id || p.reference || index)} emptyIcon="fa-money-check" emptyTitle="No payout requests yet" />}
      </div>
    </div>
  );
}

/* ── Submission history ─────────────────────────────────────── */
function Activity() {
  const { uid, goTab } = useDco();
  const [status, setStatus] = useState('');
  const [entity, setEntity] = useState('');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => { const timer = window.setTimeout(() => { setTerm(search.trim()); setPage(1); }, 350); return () => window.clearTimeout(timer); }, [search]);
  const summary = useLoad((signal) => financeApi.submissionSummary(uid, signal), [uid]);
  const list = useLoad((signal) => financeApi.submissions(uid, { page, status, entity, search: term }, signal), [uid, page, status, entity, term]);
  const rows = list.data?.items ?? [];
  const pages = list.data?.totalPages ?? 1;
  const totals = summary.data ?? {};

  const columns = useMemo<Column<Submission>[]>(() => [
    { key: 'date', header: 'Submitted', render: (s) => formatDateTime(s.submitted_at) || '—' },
    { key: 'kind', header: 'Type', render: (s) => <span class={`dc-kind dc-kind--${s.entity_type}`}><i class={`fas ${s.entity_type === 'club' ? 'fa-shield-halved' : 'fa-person-running'}`} aria-hidden="true"></i> {s.tracking_type === 'reason' ? 'Not tracked' : s.entity_type === 'club' ? 'Club match' : 'Player'}</span> },
    { key: 'what', header: 'Tracked', render: (s) => (s.entity_type === 'club' ? `${text(s.home_team) || 'Home'} ${s.home_score ?? '–'} : ${s.away_score ?? '–'} ${text(s.away_team) || 'Away'}` : text(s.player_name) || '—') },
    { key: 'match', header: 'Match', render: (s) => (s.entity_type === 'club' ? formatDate(s.match_date) || '—' : [text(s.home_team), text(s.away_team)].filter(Boolean).join(' vs ') || '—') },
    { key: 'events', header: 'Events', render: (s) => (s.tracking_type === 'reason' ? '—' : s.event_count ?? 0) },
    { key: 'status', header: 'Status', render: (s) => <span class={`badge ${statusTone(s.status)}`} title={text(s.rejection_reason || s.reason)}>{statusLabel(s.status)}</span> },
  ], []);

  return (
    <div>
      <div class="metrics-grid dc-metrics">
        <div class="metric-card"><div class="metric-val">{totals.total ?? '—'}</div><div class="metric-lbl">Submissions</div></div>
        <div class="metric-card"><div class="metric-val">{totals.approved ?? '—'}</div><div class="metric-lbl">Approved</div></div>
        <div class="metric-card"><div class="metric-val">{totals.pending ?? '—'}</div><div class="metric-lbl">Awaiting approval</div></div>
        <div class="metric-card"><div class="metric-val">{totals.needs_action ?? '—'}</div><div class="metric-lbl">Sent back</div></div>
        <div class="metric-card"><div class="metric-val">{totals.total ? `${totals.approval_rate}%` : '—'}</div><div class="metric-lbl">Approval rate</div></div>
      </div>
      <div class="card">
        <div class="card-title"><i class="fas fa-folder-open" aria-hidden="true"></i> Submission History</div>
        <div class="dc-filters">
          <label class="sr-only" for="dc-sub-search">Search submissions</label>
          <input id="dc-sub-search" type="search" placeholder="Search player, club or match…" value={search} onInput={(event) => setSearch(event.currentTarget.value)} />
          <select class="dc-select" aria-label="Status" value={status} onChange={(event) => { setStatus(event.currentTarget.value); setPage(1); }}>
            <option value="">All statuses</option><option value="approved">Approved</option><option value="pending_approval">Awaiting approval</option><option value="rejected">Sent back</option>
          </select>
          <select class="dc-select" aria-label="Type" value={entity} onChange={(event) => { setEntity(event.currentTarget.value); setPage(1); }}>
            <option value="">Players and clubs</option><option value="player">Players</option><option value="club">Club matches</option>
          </select>
        </div>
        {list.error && !list.data ? <EmptyState tone="error" title="Submissions could not be loaded" onRetry={list.reload} />
          : list.loading && !list.data ? <EnejiLoader variant="inline" label="Loading submissions…" />
          : <DataTable caption="Stats submissions" columns={columns} rows={rows} tableClass="dc-table" rowKey={(s, index) => s._id || index}
              emptyIcon="fa-folder-open" emptyTitle="No submissions found" emptyHint="Stats you submit from the tracker are listed here with their approval status." />}
        {pages > 1 ? (
          <div class="pagination" role="navigation" aria-label="Submission pages">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span>Page {page} of {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        ) : null}
        {rows.some((s) => s.status === 'rejected') ? <p class="info-note" style="margin-top:.75rem;"><i class="fas fa-circle-info" aria-hidden="true"></i> Work that was sent back can be tracked and submitted again from <button type="button" class="dc-link" onClick={() => goTab('assignments')}>Assignments</button>.</p> : null}
      </div>
    </div>
  );
}

export default function FinanceTab({ active }: { active: boolean }) {
  const { requestedSubTab } = useDco();
  const [view, setView] = useState<View>('tokens');
  useEffect(() => { if (active && requestedSubTab && ['tokens', 'earnings', 'activity'].includes(requestedSubTab)) setView(requestedSubTab as View); }, [active, requestedSubTab]);
  return (
    <div>
      <SubTabs label="Finance sections" maxWidth={560} active={view} onChange={setView} items={[
        { id: 'tokens', label: 'Tokens', icon: 'fa-coins' },
        { id: 'earnings', label: 'Earnings & Payouts', icon: 'fa-sack-dollar' },
        { id: 'activity', label: 'Submissions', icon: 'fa-folder-open' },
      ]} />
      {view === 'tokens' ? <Tokens /> : view === 'earnings' ? <Earnings active={active} /> : <Activity />}
    </div>
  );
}
