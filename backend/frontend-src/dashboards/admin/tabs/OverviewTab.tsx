/** Overview — live totals and the work waiting for an administrator, each linking to the section that handles it. */
import { financeApi, messagesApi, opsApi, usersApi } from '../api';
import EmptyState from '../components/EmptyState';
import { Identity, Kpi, Live, RefreshButton, Section, StatusBadge } from '../components/ui';
import { fmtCount, fmtDate, formatMoney, human, listOf, personName, pick, text, timeAgo, toNumber } from '../lib/format';
import { useAdmin, useLoad } from '../state/useAdmin';
import type { Dict } from '../types';

interface Snapshot { users: number | null; subscriptions: number | null; tokens: number | null; wallets: number | null; statsOpen: number | null; payments: Dict[]; payouts: Dict[]; tickets: Dict[]; stats: Dict[]; failed: string[]; }

const settled = <T,>(result: PromiseSettledResult<T>): T | null => (result.status === 'fulfilled' ? result.value : null);
const CLOSED = ['completed', 'rejected', 'cancelled', 'canceled'];

export default function OverviewTab({ active }: { active: boolean }) {
  const { admin, queue, goTab, refreshQueue } = useAdmin();
  const { data, loading, error, reload } = useLoad<Snapshot>(async (signal) => {
    const results = await Promise.allSettled([
      usersApi.list({ page: 1, limit: 1 }, signal),
      financeApi.subscriptions({ status: 'active', page: 1, limit: 1 }, signal),
      financeApi.tokenOverview(signal),
      financeApi.payments({ status: 'pending_review,receipt_uploaded', page: 1, limit: 5 }, signal),
      financeApi.payouts({ status: 'pending', page: 1, limit: 5 }, signal),
      messagesApi.tickets({ status: 'open', page: 1, limit: 5 }, signal),
      opsApi.statsRequests(1, 25, signal),
    ]);
    if (results.every((result) => result.status === 'rejected')) throw (results[0] as PromiseRejectedResult).reason;
    const names = ['Users', 'Subscriptions', 'Tokens', 'Payments', 'Payouts', 'Support', 'Stats requests'];
    const [users, subs, tokens, payments, payouts, tickets, stats] = results.map(settled) as (Dict | null)[];
    const statsRows = listOf<Dict>(stats, ['requests']);
    return {
      users: users ? toNumber(users.total) : null,
      subscriptions: subs ? toNumber(subs.total) : null,
      tokens: tokens ? toNumber(tokens.total_tokens_in_circulation) : null,
      wallets: tokens ? toNumber(tokens.wallet_count) : null,
      statsOpen: stats ? statsRows.filter((row) => !CLOSED.includes(String(row.status || '').toLowerCase())).length : null,
      payments: listOf<Dict>(payments, ['intents', 'payments']),
      payouts: listOf<Dict>(payouts, ['payouts']),
      tickets: listOf<Dict>(tickets, ['tickets']),
      stats: statsRows.slice(0, 5),
      failed: names.filter((_, index) => results[index].status === 'rejected'),
    };
  }, [], active);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const count = (value: number | null) => (value === null ? '—' : fmtCount(value));
  const refresh = () => { reload(); refreshQueue(); };
  const waiting = queue.payments + queue.approvals + queue.payouts + queue.tickets + queue.background + queue.deletions;

  return (
    <div class="stack">
      <div class="hero">
        <div>
          <div class="hero__eyebrow">Operations snapshot</div>
          <h1 class="hero__title">{greeting}, {personName(admin, 'Administrator').split(' ')[0]}</h1>
          <p class="hero__text">{waiting > 0 ? `${fmtCount(waiting)} ${waiting === 1 ? 'item is' : 'items are'} waiting for your review.` : 'Nothing is waiting for review right now.'}</p>
        </div>
        <RefreshButton onClick={refresh} busy={loading} />
      </div>

      <Live loading={loading} error={error} onRetry={reload} label="Loading live totals…" hasData={!!data}>
        {data ? (
          <div class="stack">
            {data.failed.length ? <div class="info-note info-note--warn" role="alert"><i class="fas fa-triangle-exclamation" aria-hidden="true"></i> Could not load: {data.failed.join(', ')}. Those figures show a dash.</div> : null}

            <div class="kpi-grid">
              <Kpi label="Payments to review" value={fmtCount(queue.payments)} icon="fa-receipt" tone="red" hint="Receipts uploaded" onClick={() => goTab('finance', 'payments')} />
              <Kpi label="Pending approvals" value={fmtCount(queue.approvals)} icon="fa-user-check" tone="amber" hint="Players and scouts" onClick={() => goTab('users', 'approvals')} />
              <Kpi label="Pending payouts" value={fmtCount(queue.payouts)} icon="fa-money-bill-transfer" tone="violet" hint="DCO and supervisor" onClick={() => goTab('finance', 'payouts')} />
              <Kpi label="Open support tickets" value={fmtCount(queue.tickets)} icon="fa-headset" tone="blue" onClick={() => goTab('messages', 'support')} />
              <Kpi label="Background checks" value={fmtCount(queue.background)} icon="fa-shield-halved" tone="amber" hint="Awaiting a decision" onClick={() => goTab('users', 'background')} />
              <Kpi label="Deletion requests" value={fmtCount(queue.deletions)} icon="fa-user-xmark" tone="red" hint="Players and clubs" onClick={() => goTab('users', 'deletions')} />
              <Kpi label="Total users" value={count(data.users)} icon="fa-users" tone="blue" onClick={() => goTab('users', 'all')} />
              <Kpi label="Active subscriptions" value={count(data.subscriptions)} icon="fa-crown" tone="green" onClick={() => goTab('finance', 'subscriptions')} />
              <Kpi label="Tokens in circulation" value={count(data.tokens)} icon="fa-coins" tone="gold" hint={data.wallets === null ? undefined : `${fmtCount(data.wallets)} wallets`} onClick={() => goTab('finance', 'tokens')} />
              <Kpi label="Open stats requests" value={count(data.statsOpen)} icon="fa-chart-bar" tone="violet" hint="Among the latest 25" onClick={() => goTab('operations', 'stats')} />
            </div>

            <div class="grid-2">
              <Section title="Payments waiting for review" icon="fa-receipt" actions={<button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('finance', 'payments')}>Review payments</button>}>
                {data.payments.length ? (
                  <ul class="rows">
                    {data.payments.map((row) => (
                      <li key={text(row, ['tx_ref', '_id'])} class="row">
                        <Identity name={text(row, ['user_name', 'user_id'], 'Unknown account')} sub={<>{human(row.role || row.user_type)} · {human(String(row.payment_type || '').toLowerCase()) || 'Payment'}</>} />
                        <span class="row__end"><strong>{formatMoney(row.amount, row.currency)}</strong><small>{timeAgo(pick(row, ['submitted_at', 'created_at']))}</small></span>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState compact icon="fa-circle-check" title="No receipts are waiting for review" />}
              </Section>

              <Section title="Pending payouts" icon="fa-money-bill-transfer" actions={<button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('finance', 'payouts')}>Review payouts</button>}>
                {data.payouts.length ? (
                  <ul class="rows">
                    {data.payouts.map((row) => (
                      <li key={text(row, ['payout_id', '_id'])} class="row">
                        <Identity name={text(row, ['user_name', 'name', 'account_name', 'user_id', 'dco_id', 'supervisor_id'], 'Account')} sub={human(row.role || row.user_type)} tone="gold" />
                        <span class="row__end"><strong>{formatMoney(row.amount, row.currency)}</strong><small>{timeAgo(pick(row, ['created_at', 'requested_at']))}</small></span>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState compact icon="fa-circle-check" title="No payouts are waiting" />}
              </Section>

              <Section title="Latest stats requests" icon="fa-chart-line" actions={<button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('operations', 'stats')}>Open requests</button>}>
                {data.stats.length ? (
                  <ul class="rows">
                    {data.stats.map((row) => (
                      <li key={text(row, ['request_id', '_id'])} class="row">
                        <span class="identity__text">
                          <strong>{text(row, ['player_name', 'club_name', 'requested_by_name'], 'Stats request')}</strong>
                          <small>{[row.home_team, row.away_team].filter(Boolean).join(' vs ') || 'Match not set'} · {fmtDate(row.match_date)}</small>
                        </span>
                        <StatusBadge value={row.status || 'pending'} />
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState compact title="No stats requests yet" />}
              </Section>

              <Section title="Open support tickets" icon="fa-headset" actions={<button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('messages', 'support')}>Go to inbox</button>}>
                {data.tickets.length ? (
                  <ul class="rows">
                    {data.tickets.map((row) => (
                      <li key={text(row, ['ticket_id', '_id'])} class="row">
                        <span class="identity__text">
                          <strong>{text(row, ['subject', 'reason'], 'Support ticket')}</strong>
                          <small>{text(row, ['user_name', 'name', 'email'], 'Unknown sender')}{row.user_role ? ` · ${human(row.user_role)}` : ''}</small>
                        </span>
                        <span class="row__end"><small>{timeAgo(row.created_at)}</small></span>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState compact icon="fa-circle-check" title="No open tickets" />}
              </Section>
            </div>
          </div>
        ) : null}
      </Live>
    </div>
  );
}
