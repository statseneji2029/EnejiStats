/** Overview — roster health, expiring contracts, open proposals and the latest alerts. */
import { contractApi, notificationApi, rosterApi } from '../api';
import EmptyState from '../components/EmptyState';
import { Avatar, Loadable, Metric, SectionHead, Tag } from '../components/ui';
import { first, formatDate, timeAgo, titleCase } from '../lib/format';
import { daysLeft, proposalMeta } from '../lib/players';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

export default function OverviewTab({ active }: { active: boolean }) {
  const { uid, user, goTab, version, openWizard } = useDash();
  const roster = useLoad((signal) => rosterApi.list(uid, signal), [uid, version], active);
  const proposals = useLoad((signal) => contractApi.proposals(uid, signal), [uid, version], active);
  const notices = useLoad((signal) => notificationApi.list(uid, signal), [uid, version], active);
  const name = first(user.name, user.full_name, user.first_name) || 'Agent';
  const status = String(user.subscription_status || user.subscriptionStatus || 'trial').toLowerCase();

  return (
    <>
      <div class="ag-banner">
        <Avatar name={name} photo={first(user.photo_url, user.photoUrl, user.avatar)} size={64} />
        <div class="ag-banner__main">
          <h1>Welcome back, {name.split(' ')[0]}</h1>
          <p>Manage the players you represent, discover talent with verified statistics and follow every proposal.</p>
        </div>
        <Tag tone={status === 'active' ? 'green' : 'amber'} icon="fa-crown">{titleCase(status)} plan</Tag>
      </div>

      <Loadable state={roster} label="Roster">
        {(data) => (
          <div class="metrics-grid ag-metrics">
            <Metric label="Players represented" value={data.summary.total} icon="fa-users" onClick={() => goTab('players')} />
            <Metric label="Under contract" value={data.summary.active} icon="fa-file-signature" tone="good" onClick={() => goTab('contracts')} />
            <Metric label="Expiring within 60 days" value={data.summary.expiringSoon} icon="fa-hourglass-half" tone={data.summary.expiringSoon ? 'alert' : undefined} onClick={() => goTab('contracts')} />
            <Metric label="Without a contract" value={data.summary.freeAgents} icon="fa-user-clock" onClick={() => goTab('players')} />
          </div>
        )}
      </Loadable>

      <div class="card">
        <SectionHead title="Quick actions" icon="fa-bolt" />
        <div class="ag-quick">
          <button type="button" onClick={() => goTab('find')}><i class="fas fa-magnifying-glass" aria-hidden="true"></i>Find players<span>Search by position, location and statistics</span></button>
          <button type="button" onClick={() => goTab('players', 'add')}><i class="fas fa-user-plus" aria-hidden="true"></i>Add a player<span>Record a player you already represent</span></button>
          <button type="button" onClick={() => goTab('reports', 'new')}><i class="fas fa-file-lines" aria-hidden="true"></i>Create a report<span>Portfolio, contract or player summary</span></button>
          <button type="button" onClick={() => openWizard('TOKEN_PURCHASE')}><i class="fas fa-coins" aria-hidden="true"></i>Buy tokens<span>Fund statistics for your players</span></button>
        </div>
      </div>

      <div class="ag-columns">
        <div class="card">
          <SectionHead title="Contracts needing attention" icon="fa-triangle-exclamation" />
          <Loadable state={roster} label="Contracts">
            {(data) => {
              const due = data.players.filter((player) => player.contractStatus === 'expiring_soon' || player.contractStatus === 'expired');
              if (!due.length) return <EmptyState compact icon="fa-circle-check" title="No contract is close to its end date" />;
              return (
                <>
                  {due.slice(0, 6).map((player) => {
                    const days = daysLeft(player.contract?.endDate);
                    const expired = player.contractStatus === 'expired';
                    return (
                      <div key={player.id} class={`ag-alert-row ${expired ? 'ag-alert-row--red' : ''}`}>
                        <Avatar name={player.name} photo={player.photoUrl} size={34} />
                        <span><strong>{player.name}</strong><br />{expired ? 'Expired' : 'Ends'} {formatDate(player.contract?.endDate)}{days !== null && !expired ? ` · ${days} day${days === 1 ? '' : 's'} left` : ''}</span>
                        <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('players', player.id)}>Open</button>
                      </div>
                    );
                  })}
                </>
              );
            }}
          </Loadable>
        </div>

        <div class="card">
          <SectionHead title="Recent proposals" icon="fa-paper-plane"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('contracts', 'proposals')}>View all</button></SectionHead>
          <Loadable state={proposals} label="Proposals">
            {(data) => (data.proposals.length ? (
              <ul class="ag-list">
                {data.proposals.slice(0, 5).map((proposal) => {
                  const meta = proposalMeta(proposal.status);
                  return (
                    <li key={proposal.id}>
                      <span class="ag-list__main"><strong>{proposal.playerName}</strong><span>Sent {timeAgo(proposal.createdAt) || formatDate(proposal.createdAt)}</span></span>
                      <Tag tone={meta.tone}>{meta.label}</Tag>
                    </li>
                  );
                })}
              </ul>
            ) : <EmptyState compact icon="fa-paper-plane" title="No proposals sent yet" hint="Find a player and send your first proposal." />)}
          </Loadable>
        </div>
      </div>

      <div class="card">
        <SectionHead title="Latest notifications" icon="fa-bell"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('notifications')}>View all</button></SectionHead>
        <Loadable state={notices} label="Notifications">
          {(data) => (data.notifications.length ? (
            <ul class="ag-list">
              {data.notifications.slice(0, 5).map((notice) => (
                <li key={notice.id}>
                  <span class="ag-list__main"><strong>{notice.title || titleCase(notice.type) || "Notification"}</strong><span>{notice.message}</span></span>
                  <span class="ag-muted">{timeAgo(notice.createdAt)}</span>
                  {!notice.isRead ? <Tag tone="blue">New</Tag> : null}
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="fa-bell-slash" title="No notifications yet" />)}
        </Loadable>
      </div>
    </>
  );
}
