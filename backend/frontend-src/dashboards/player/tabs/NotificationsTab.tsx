/** NotificationsTab — inbox, agent contract status, stats requests and the token transaction ledger. */
import { useMemo, useState } from 'preact/hooks';
import { playerApi } from '../api';
import DataTable, { type Column } from '../components/DataTable';
import EmptyState from '../components/EmptyState';
import PendingPayments from '../components/PendingPayments';
import SubTabs from '../components/SubTabs';
import { fmtDate, timeAgo } from '../lib/format';
import { useDashboard } from '../state/usePlayerDashboard';
import type { PlayerNotification, StatsRequest, Transaction } from '../types';
import { contractStatus } from './career/Contracts';

type Section = 'notifications' | 'agentcontract' | 'statsrequests' | 'txhistory';
type Filter = 'all' | 'contract' | 'stats' | 'token' | 'competition' | 'admin';

const FILTERS: Filter[] = ['all', 'contract', 'stats', 'token', 'competition', 'admin'];
const OPEN_REQUEST_STATES = ['pending', 'assigned', 'in progress', 'in_progress'];
/** Read by the Match Centre request form to prefill a matchday fixture. */
const PREFILL_KEY = 'enejistats-player-stats-prefill';

const notificationId = (n: PlayerNotification) => String(n._id || n.id || '');
const matchesFilter = (n: PlayerNotification, filter: Filter) =>
  filter === 'all' || !!n.type?.includes(filter) || (filter === 'token' && !!n.type?.startsWith('payment')) || (filter === 'stats' && n.type === 'matchday_squad_selected');
const notificationIcon = (type?: string) => {
  if (type === 'token_credit' || type === 'token_refund') return 'fa-coins';
  if (type?.startsWith('payment')) return 'fa-receipt';
  if (type === 'stats_submitted' || type === 'stats' || type === 'matchday_squad_selected') return 'fa-futbol';
  if (type?.includes('contract')) return 'fa-file-contract';
  if (type === 'competition' || type === 'trial') return 'fa-trophy';
  if (type === 'admin') return 'fa-shield-halved';
  return 'fa-bell';
};
const txDate = (t: Transaction) => t.date || t.created_at || t.timestamp || t.transaction_date;
const requestBadge = (status?: string) => {
  const value = String(status || '').toLowerCase();
  if (['completed', 'verified', 'approved'].includes(value)) return 'badge-green';
  if (['rejected', 'cancelled'].includes(value)) return 'badge-gray';
  return 'badge-yellow';
};

const REQUEST_COLUMNS: Column<StatsRequest>[] = [
  { key: 'ref', header: 'Reference', render: (r) => <strong>{r.reference_id || r.request_id || '—'}</strong> },
  { key: 'fixture', header: 'Fixture', render: (r) => `${r.home_team || r.homeTeam || '—'} vs ${r.away_team || r.awayTeam || '—'}` },
  { key: 'date', header: 'Date', render: (r) => fmtDate(r.match_date || r.date) },
  { key: 'by', header: 'Submitted By', render: (r) => (r.supervisor_grant ? 'Supervisor' : r.submitted_by_role === 'content_manager' || r.manager_id ? 'Content Manager' : 'You') },
  { key: 'tokens', header: 'Tokens', render: (r) => (r.grant_status === 'submitted' || r.grant_status === 'owed' ? `${r.grant_tokens} to pay` : r.token_cost || 0) },
  { key: 'status', header: 'Status', render: (r) => <span class={`badge ${requestBadge(r.status)}`}>{r.status || 'Pending'}</span> },
];

const TX_COLUMNS: Column<Transaction>[] = [
  { key: 'date', header: 'Date', style: 'white-space:nowrap;', render: (t) => fmtDate(txDate(t)) },
  { key: 'type', header: 'Type', render: (t) => String(t.type || '').replace(/_/g, ' ').toUpperCase() },
  { key: 'description', header: 'Description', style: 'max-width:250px;', render: (t) => t.description || '—' },
  { key: 'amount', header: 'Amount', className: (t) => (String(t.amount ?? '').startsWith('+') || Number(t.amount) > 0 ? 'token-credit' : 'token-debit'), render: (t) => t.amount ?? '—' },
  { key: 'locked', header: 'Locked', render: (t) => t.locked ?? '—' },
  { key: 'status', header: 'Status', render: (t) => <span class={`badge ${t.status === 'completed' ? 'badge-green' : t.status === 'pending' || t.status === 'locked' ? 'badge-yellow' : 'badge-gray'}`}>{t.status || '—'}</span> },
];

export default function NotificationsTab() {
  const { data, uid, toast, patch, reload, goTab, failed, openWizard } = useDashboard();
  const { notifications, activeContract, statsRequests, transactions } = data;
  const [section, setSection] = useState<Section>('notifications');
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tx, setTx] = useState({ type: 'all', status: 'all', from: '', to: '' });

  const unreadCount = notifications.filter((n) => !n.read).length;
  const openRequests = statsRequests.filter((r) => OPEN_REQUEST_STATES.includes(String(r.status || '').toLowerCase())).length;
  const visible = useMemo(() => notifications.filter((n) => matchesFilter(n, filter)), [notifications, filter]);
  const status = contractStatus(activeContract);

  const filteredTx = useMemo(() => transactions.filter((t) => {
    if (tx.type !== 'all' && t.type !== tx.type) return false;
    if (tx.status !== 'all' && t.status !== tx.status) return false;
    const when = new Date(txDate(t) || 0);
    if (tx.from && when < new Date(tx.from)) return false;
    if (tx.to) { const end = new Date(tx.to); end.setHours(23, 59, 59, 999); if (when > end) return false; }
    return true;
  }), [transactions, tx]);

  const markRead = async (id: string) => {
    patch((current) => ({ notifications: current.notifications.map((n) => (notificationId(n) === id ? { ...n, read: true } : n)) }));
    try { await playerApi.markNotificationRead(uid, id); } catch { void reload(['notifications']); }
  };
  const markAllRead = async () => {
    patch((current) => ({ notifications: current.notifications.map((n) => ({ ...n, read: true })) }));
    try { await playerApi.markAllNotificationsRead(uid); }
    catch { toast('Notifications could not be marked as read.', 'error'); void reload(['notifications']); }
  };
  const remove = async (id: string) => {
    patch((current) => ({ notifications: current.notifications.filter((n) => notificationId(n) !== id) }));
    try { await playerApi.deleteNotification(uid, id); }
    catch { toast('The notification could not be deleted.', 'error'); void reload(['notifications']); }
  };
  const openMatchdayRequest = (notification: PlayerNotification) => {
    const payload = notification.action_payload || notification.payload || {};
    try {
      localStorage.setItem(PREFILL_KEY, JSON.stringify({ ...payload, match_id: notification.match_id || payload.match_id || '', source_notification_id: notificationId(notification) }));
    } catch { /* the form simply opens empty */ }
    goTab('matchcentre', 'prefill');
  };
  const refreshRequests = async () => {
    setRefreshing(true);
    const bad = await reload(['statsRequests', 'notifications']);
    setRefreshing(false);
    if (bad.length) toast('Stats requests could not be refreshed.', 'error');
  };

  return (
    <div>
      <SubTabs label="Notification sections" maxWidth={640} active={section} onChange={setSection} items={[
        { id: 'notifications', label: 'Notifications', icon: 'fa-bell', badge: unreadCount },
        { id: 'agentcontract', label: 'Agent Contract', icon: 'fa-file-contract' },
        { id: 'statsrequests', label: 'Stats Requests', icon: 'fa-futbol', badge: openRequests, badgeTone: 'amber' },
        { id: 'txhistory', label: 'Transaction History', icon: 'fa-clock-rotate-left' },
      ]} />

      {/* An unfinished payment is actionable from the inbox and from the transaction history. */}
      {section === 'notifications' || section === 'txhistory' ? <PendingPayments onResume={openWizard} toast={toast} onChanged={() => { void reload(['tokens', 'transactions', 'notifications']); }} /> : null}

      {section === 'notifications' ? (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-bell" aria-hidden="true"></i> Notifications {unreadCount > 0 ? <span class="count-pill">{unreadCount}</span> : null}</span>
            {unreadCount > 0 ? <button type="button" class="btn btn-sm btn-outline" onClick={() => { void markAllRead(); }}>Mark All Read</button> : null}
          </div>
          <SubTabs label="Filter notifications" className="notification-filter-tabs" active={filter} onChange={setFilter}
            items={FILTERS.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) }))} />
          {failed.includes('notifications') && !notifications.length ? <EmptyState tone="error" title="Notifications could not be loaded" onRetry={() => { void reload(['notifications']); }} />
            : visible.length === 0 ? <EmptyState icon="fa-bell-slash" title="No notifications" />
            : visible.map((n) => {
              const id = notificationId(n);
              const isExpanded = expanded === id;
              const text = n.message || n.body || '—';
              return (
                <div key={id} class={`notif-item ${!n.read ? 'unread' : ''}`}>
                  <div class="notif-item-row">
                    <button type="button" class="notif-item-main" aria-expanded={isExpanded} onClick={() => { setExpanded(isExpanded ? null : id); if (!n.read) void markRead(id); }}>
                      <span class="notif-icon"><i class={`fas ${notificationIcon(n.type)}`} aria-hidden="true"></i></span>
                      <span class="notif-body">
                        <span class="notif-type">{String(n.type || 'notification').replace(/_/g, ' ').toUpperCase()}{!n.read ? <span class="sr-only"> (unread)</span> : null}</span>
                        <span class="notif-msg">{text}</span>
                        <span class="notif-time">{timeAgo(n.created_at || n.timestamp)}</span>
                      </span>
                    </button>
                    <div class="notif-tick-wrap">
                      <span class={`notif-tick ${!n.read ? 'unread' : 'read'}`} aria-hidden="true">{!n.read ? '✓' : '✓✓'}</span>
                      <button type="button" class="notif-delete" aria-label="Delete notification" onClick={() => { void remove(id); }}><i class="fas fa-trash" aria-hidden="true"></i></button>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div class="notif-expanded">{text}
                      {n.type === 'matchday_squad_selected' ? (
                        <button type="button" class="btn btn-sm btn-primary" style="display:block;margin-top:.65rem;" onClick={() => openMatchdayRequest(n)}><i class="fas fa-paper-plane" aria-hidden="true"></i> Open prefilled stats request</button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
        </div>
      ) : null}

      {section === 'agentcontract' ? (
        activeContract ? (
          <div class="contract-active-card">
            <span class={`contract-status-badge ${status.className}`}>{status.text}</span>
            <div class="contract-agent-name"><i class="fas fa-user-tie" aria-hidden="true"></i> {activeContract.agent_name}</div>
            <div class="contract-meta">
              <span><i class="fas fa-calendar" aria-hidden="true"></i> Start: {fmtDate(activeContract.start_date)}</span>
              <span><i class="fas fa-calendar-xmark" aria-hidden="true"></i> End: {fmtDate(activeContract.end_date)}</span>
            </div>
            <div class="contract-countdown">{status.days} days remaining</div>
          </div>
        ) : (
          <div class="card">
            <div class="card-title"><i class="fas fa-user-tie" aria-hidden="true"></i> Agent Contract Status</div>
            <EmptyState compact icon="fa-user-slash" title="No active agent contract" hint="You are open for agent representation" />
          </div>
        )
      ) : null}

      {section === 'statsrequests' ? (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-futbol" aria-hidden="true"></i> My Stats Requests</span>
            <button type="button" class="btn btn-sm btn-outline" disabled={refreshing} onClick={() => { void refreshRequests(); }}><i class={`fas fa-rotate ${refreshing ? 'fa-spin' : ''}`} aria-hidden="true"></i> Refresh</button>
          </div>
          <DataTable caption="My stats requests" columns={REQUEST_COLUMNS} rows={statsRequests} rowKey={(r, index) => String(r.reference_id || r.request_id || r._id || index)}
            emptyIcon="fa-inbox" emptyTitle="No stats requests yet" emptyHint="Requests submitted by you or your Content Manager will appear here." />
        </div>
      ) : null}

      {section === 'txhistory' ? (
        <div class="card">
          <div class="card-title"><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> Transaction History</div>
          <div class="filter-controls">
            <select aria-label="Transaction type" value={tx.type} onChange={(event) => setTx({ ...tx, type: event.currentTarget.value })}>
              <option value="all">All Types</option>
              <option value="credit">Credits</option>
              <option value="debit">Debits</option>
              <option value="token_purchase">Token Purchase</option>
              <option value="stats_request">Stats Request</option>
              <option value="token_refund">Refund</option>
            </select>
            <select aria-label="Transaction status" value={tx.status} onChange={(event) => setTx({ ...tx, status: event.currentTarget.value })}>
              <option value="all">All Status</option>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="locked">Locked</option>
            </select>
            <div class="filter-dates">
              <input type="date" aria-label="From date" value={tx.from} max={tx.to || undefined} onChange={(event) => setTx({ ...tx, from: event.currentTarget.value })} />
              <span>to</span>
              <input type="date" aria-label="To date" value={tx.to} min={tx.from || undefined} onChange={(event) => setTx({ ...tx, to: event.currentTarget.value })} />
            </div>
          </div>
          {failed.includes('transactions') && !transactions.length
            ? <EmptyState tone="error" title="Transactions could not be loaded" onRetry={() => { void reload(['transactions']); }} />
            : <DataTable caption="Token transactions" columns={TX_COLUMNS} rows={filteredTx} pageSize={10} resetKey={`${tx.type}|${tx.status}|${tx.from}|${tx.to}`}
                rowKey={(t, index) => String(t._id || t.id || t.reference || index)} emptyIcon="fa-receipt" emptyTitle="No transactions found" />}
        </div>
      ) : null}
    </div>
  );
}
