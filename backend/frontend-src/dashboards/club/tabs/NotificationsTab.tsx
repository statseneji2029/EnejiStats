/**
 * NotificationsTab — inbox plus the two request ledgers a club follows:
 * stats-tracking requests (its own and its players') and match requests
 * exchanged with other clubs. Each notification opens the place it refers to.
 */
import { useMemo, useState } from 'preact/hooks';
import { clubApi } from '../api';
import DataTable, { type Column } from '../components/DataTable';
import EmptyState from '../components/EmptyState';
import PendingPayments from '../components/PendingPayments';
import SubTabs from '../components/SubTabs';
import { fmtDate, properCase, timeAgo } from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import type { ClubNotification, Dict, MatchCentreView } from '../types';

type Section = 'notifications' | 'statsrequests' | 'matchrequests';
type Filter = 'all' | 'match' | 'stats' | 'player' | 'token' | 'competition' | 'admin';

const FILTERS: Filter[] = ['all', 'match', 'stats', 'player', 'token', 'competition', 'admin'];
const OPEN_STATES = ['pending', 'assigned', 'in progress', 'in_progress', 'modified'];

const notificationId = (n: ClubNotification) => String(n._id || n.id || '');
const matchesFilter = (n: ClubNotification, filter: Filter) => {
  const type = String(n.type || '');
  if (filter === 'all') return true;
  if (filter === 'match') return type.startsWith('match') || type === 'matchday_squad_selected';
  if (filter === 'player') return type.includes('player');
  return type.includes(filter);
};
const notificationIcon = (type = '') => {
  if (type.startsWith('token')) return 'fa-coins';
  if (type === 'match_request') return 'fa-handshake';
  if (type === 'match_scheduled' || type.startsWith('matchday')) return 'fa-people-group';
  if (type.startsWith('match')) return 'fa-futbol';
  if (type.includes('stats')) return 'fa-satellite-dish';
  if (type.includes('player')) return 'fa-user';
  if (type === 'competition') return 'fa-trophy';
  if (type === 'admin') return 'fa-shield-halved';
  return 'fa-bell';
};
/** Where a notification leads inside the dashboard, if anywhere. */
const destinationOf = (n: ClubNotification): { label: string; view: MatchCentreView; matchId?: string } | null => {
  const type = String(n.type || '');
  const url = String(n.action_url || '');
  const matchId = String(n.match_id || (url.includes('match_id=') ? new URLSearchParams(url.split('?')[1] || '').get('match_id') || '' : '')) || undefined;
  if (url.includes('matchday-lineup') || type === 'match_scheduled' || type.startsWith('matchday')) return { label: 'Open squad & lineup', view: 'matchday-lineup', matchId };
  if (type === 'match_request') return { label: 'Open match requests', view: 'match-requests' };
  if (type.includes('stats') || type.includes('player')) return { label: 'Open stats tracking', view: 'stats-tracking' };
  if (type === 'competition') return { label: 'View competitions', view: 'competitions' };
  return null;
};
const statusBadge = (status?: string) => {
  const value = String(status || '').toLowerCase();
  if (['completed', 'verified', 'approved', 'accepted', 'confirmed', 'match_created'].includes(value)) return 'badge-green';
  if (['rejected', 'cancelled', 'declined', 'expired'].includes(value)) return 'badge-red';
  if (value === 'modified') return 'badge-blue';
  return 'badge-yellow';
};
const fixtureOf = (r: Dict) => `${r.home_team || r.homeTeam || '—'} vs ${r.away_team || r.awayTeam || '—'}`;

const STATS_COLUMNS: Column<Dict>[] = [
  { key: 'ref', header: 'Reference', render: (r) => <strong class="cd-mono">{r.reference_id || r.request_id || '—'}</strong> },
  { key: 'fixture', header: 'Fixture', render: fixtureOf },
  { key: 'date', header: 'Date', style: 'white-space:nowrap;', render: (r) => fmtDate(r.match_date || r.matchDate || r.date) },
  { key: 'tracking', header: 'Tracking', render: (r) => properCase(r.tracking_type || r.trackingType || '—') },
  { key: 'by', header: 'Requested By', render: (r) => (r.request_origin === 'player' || r.submitted_by_role === 'player' ? `Player${r.player_name ? ` · ${r.player_name}` : ''}` : 'Club') },
  { key: 'tokens', header: 'Tokens', render: (r) => r.token_cost ?? r.tokens_reserved ?? '—' },
  { key: 'status', header: 'Status', render: (r) => <span class={`badge ${statusBadge(r.status)}`}>{r.status || 'Pending'}</span> },
];

export default function NotificationsTab() {
  const { data, uid, toast, patch, reload, failed, goTab, openMatchCentre, openWizard } = useDashboard();
  const { notifications, statsRequests, matchRequests } = data;
  const [section, setSection] = useState<Section>('notifications');
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const openStats = statsRequests.filter((r) => OPEN_STATES.includes(String(r.status || 'pending').toLowerCase())).length;
  const visible = useMemo(() => notifications.filter((n) => matchesFilter(n, filter)), [notifications, filter]);
  const threads = useMemo(() => {
    const seen = new Set<string>();
    const rows: Dict[] = [];
    ([...matchRequests.received.map((r) => ({ ...r, _dir: 'Received' })), ...matchRequests.sent.map((r) => ({ ...r, _dir: 'Sent' }))] as Dict[]).forEach((r) => {
      const key = String(r.reference_id || r.request_id || r._id || r.id || rows.length);
      if (seen.has(key)) return;
      seen.add(key);
      rows.push(r);
    });
    return rows.sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')));
  }, [matchRequests]);
  const yourTurn = threads.filter((r) => OPEN_STATES.includes(String(r.status || 'pending').toLowerCase()) && String(r.awaiting_club_id || '') === uid).length;

  const MATCH_COLUMNS: Column<Dict>[] = [
    { key: 'dir', header: '', render: (r) => <span class={`badge ${r._dir === 'Received' ? 'badge-blue' : 'badge-yellow'}`}>{r._dir}</span> },
    { key: 'opponent', header: 'Opponent', render: (r) => (r._dir === 'Sent' ? r.opponent_club_name || r.requested_club_name : r.requesting_club_name) || '—' },
    { key: 'date', header: 'Match Date', style: 'white-space:nowrap;', render: (r) => `${fmtDate(r.match_date || r.matchDate)}${r.match_time ? ` · ${String(r.match_time).slice(0, 5)}` : ''}` },
    { key: 'venue', header: 'Venue', render: (r) => r.venue_name || r.venue_address || '—' },
    { key: 'turn', header: 'Next Move', render: (r) => (!OPEN_STATES.includes(String(r.status || 'pending').toLowerCase()) ? '—' : String(r.awaiting_club_id || '') === uid ? <strong>Your club</strong> : 'Other club') },
    { key: 'status', header: 'Status', render: (r) => <span class={`badge ${statusBadge(r.status)}`}>{properCase(r.status || 'Pending')}</span> },
  ];

  const markRead = async (id: string) => {
    patch((current) => ({ notifications: current.notifications.map((n) => (notificationId(n) === id ? { ...n, read: true } : n)) }));
    try { await clubApi.markNotificationRead(uid, id); } catch { void reload(['notifications']); }
  };
  const markAllRead = async () => {
    patch((current) => ({ notifications: current.notifications.map((n) => ({ ...n, read: true })) }));
    try { await clubApi.markAllNotificationsRead(uid); }
    catch { toast('Notifications could not be marked as read.', 'error'); void reload(['notifications']); }
  };
  const remove = async (id: string) => {
    patch((current) => ({ notifications: current.notifications.filter((n) => notificationId(n) !== id) }));
    try { await clubApi.deleteNotification(uid, id); }
    catch { toast('The notification could not be deleted.', 'error'); void reload(['notifications']); }
  };
  const refresh = async () => {
    setRefreshing(true);
    const bad = await reload(['statsRequests', 'matchRequests', 'notifications']);
    setRefreshing(false);
    if (bad.length) toast('The latest requests could not be loaded.', 'error');
  };

  return (
    <div>
      <SubTabs label="Notification sections" maxWidth={640} active={section} onChange={setSection} items={[
        { id: 'notifications', label: 'Notifications', icon: 'fa-bell', badge: unreadCount },
        { id: 'statsrequests', label: 'Stats Requests', icon: 'fa-satellite-dish', badge: openStats, badgeTone: 'amber' },
        { id: 'matchrequests', label: 'Match Requests', icon: 'fa-handshake', badge: yourTurn },
      ]} />

      {/* An unfinished payment is actionable straight from the inbox. */}
      {section === 'notifications' ? <PendingPayments onResume={openWizard} toast={toast} onChanged={() => { void reload(['tokens', 'transactions', 'notifications']); }} /> : null}

      {section === 'notifications' ? (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-bell" aria-hidden="true"></i> Notifications {unreadCount > 0 ? <span class="unread-pill">{unreadCount}</span> : null}</span>
            {unreadCount > 0 ? <button type="button" class="btn btn-sm btn-outline" onClick={() => { void markAllRead(); }}>Mark All Read</button> : null}
          </div>
          <div class="filter-bar" role="group" aria-label="Filter notifications">
            {FILTERS.map((id) => <button type="button" key={id} class={`filter-btn${filter === id ? ' active' : ''}`} aria-pressed={filter === id} onClick={() => setFilter(id)}>{id.charAt(0).toUpperCase() + id.slice(1)}</button>)}
          </div>
          {failed.includes('notifications') && !notifications.length ? <EmptyState tone="error" title="Notifications could not be loaded" onRetry={() => { void reload(['notifications']); }} />
            : visible.length === 0 ? <EmptyState icon="fa-bell-slash" title="No notifications" />
            : visible.map((n) => {
              const id = notificationId(n);
              const isExpanded = expanded === id;
              const text = n.message || n.body || '—';
              const destination = destinationOf(n);
              return (
                <div key={id} class={`notif-item ${!n.read ? 'unread' : ''}`}>
                  <div class="notif-item-row">
                    <button type="button" class="notif-item-main" aria-expanded={isExpanded} onClick={() => { setExpanded(isExpanded ? null : id); if (!n.read) void markRead(id); }}>
                      <span class="notif-icon"><i class={`fas ${notificationIcon(n.type)}`} aria-hidden="true"></i></span>
                      <span class="notif-body">
                        <span class="notif-type">{String(n.type || 'notification').replace(/_/g, ' ').toUpperCase()}{!n.read ? <span class="sr-only"> (unread)</span> : null}</span>
                        {n.title ? <span class="notif-title">{n.title}</span> : null}
                        <span class="notif-msg">{text}</span>
                        <span class="notif-time">{timeAgo(n.created_at || n.timestamp)}</span>
                      </span>
                    </button>
                    <div class="notif-tick-wrap">
                      <span class={`notif-tick ${!n.read ? 'unread' : 'read'}`} aria-hidden="true">{!n.read ? '✓' : '✓✓'}</span>
                      <button type="button" class="notif-del" title="Delete" aria-label="Delete notification" onClick={() => { void remove(id); }}><i class="fas fa-trash" aria-hidden="true"></i></button>
                    </div>
                  </div>
                  {isExpanded ? (
                    <div class="notif-expanded">{text}
                      {String(n.type || '').startsWith('content_manager_contract') ? <button type="button" class="btn btn-sm btn-primary" style="display:flex;margin-top:.65rem;" onClick={() => goTab('account', 'manager')}><i class="fas fa-arrow-right" aria-hidden="true"></i> Open agreement</button> : null}
                      {destination ? <button type="button" class="btn btn-sm btn-primary" style="display:flex;margin-top:.65rem;" onClick={() => openMatchCentre(destination.view, destination.matchId)}><i class="fas fa-arrow-right" aria-hidden="true"></i> {destination.label}</button> : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
        </div>
      ) : null}

      {section === 'statsrequests' ? (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-satellite-dish" aria-hidden="true"></i> Stats Tracking Requests</span>
            <span class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" disabled={refreshing} onClick={() => { void refresh(); }}><i class={`fas fa-rotate ${refreshing ? 'fa-spin' : ''}`} aria-hidden="true"></i> Refresh</button>
              <button type="button" class="btn btn-sm btn-primary" onClick={() => openMatchCentre('stats-tracking')}><i class="fas fa-plus" aria-hidden="true"></i> New Request</button>
            </span>
          </div>
          {failed.includes('statsRequests') && !statsRequests.length ? <EmptyState tone="error" title="Stats requests could not be loaded" onRetry={() => { void reload(['statsRequests']); }} />
            : <DataTable caption="Stats tracking requests" columns={STATS_COLUMNS} rows={statsRequests} pageSize={10} tableClass="cd-table"
                rowKey={(r, index) => String(r.reference_id || r.request_id || r._id || index)}
                emptyIcon="fa-inbox" emptyTitle="No stats requests yet" emptyHint="Requests made by your club, and by your players for your matches, appear here." />}
        </div>
      ) : null}

      {section === 'matchrequests' ? (
        <div class="card">
          <div class="card-title" style="justify-content:space-between;">
            <span><i class="fas fa-handshake" aria-hidden="true"></i> Match Requests</span>
            <span class="btn-row">
              <button type="button" class="btn btn-sm btn-outline" disabled={refreshing} onClick={() => { void refresh(); }}><i class={`fas fa-rotate ${refreshing ? 'fa-spin' : ''}`} aria-hidden="true"></i> Refresh</button>
              <button type="button" class="btn btn-sm btn-primary" onClick={() => openMatchCentre('match-requests')}><i class="fas fa-arrow-right" aria-hidden="true"></i> Manage</button>
            </span>
          </div>
          {failed.includes('matchRequests') && !threads.length ? <EmptyState tone="error" title="Match requests could not be loaded" onRetry={() => { void reload(['matchRequests']); }} />
            : <DataTable caption="Match requests" columns={MATCH_COLUMNS} rows={threads} pageSize={10} tableClass="cd-table"
                rowKey={(r, index) => String(r.reference_id || r.request_id || r._id || index)}
                emptyIcon="fa-inbox" emptyTitle="No match requests yet" emptyHint="Requests you send to, or receive from, other clubs appear here." />}
        </div>
      ) : null}
    </div>
  );
}
