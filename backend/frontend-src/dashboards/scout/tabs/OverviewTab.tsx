/** Overview — the scout's workspace at a glance: watchlist, reports, plan and recent alerts. */
import { useState } from 'preact/hooks';
import { notificationApi, reportApi, scoutApi } from '../api';
import EmptyState from '../components/EmptyState';
import PlayerSheet from '../components/PlayerSheet';
import { Avatar, Loadable, Metric, SectionHead, Tag } from '../components/ui';
import { first, formatDate, timeAgo, titleCase } from '../lib/format';
import { toNotice, toReport } from '../lib/normalize';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import { useScout } from '../state/useScout';
import type { ScoutPlayer } from '../types';

export default function OverviewTab({ active }: { active: boolean }) {
  const { uid, user, goTab, version, openWizard } = useDash();
  const { watchlist, watchError, reloadWatchlist, compare } = useScout();
  const profile = useLoad((signal) => scoutApi.profile(uid, signal), [uid, version], active);
  const reports = useLoad((signal) => reportApi.list(uid, signal).then((data) => (data.reports || []).map(toReport)), [uid, version], active);
  const notices = useLoad((signal) => notificationApi.list(uid, signal).then((data) => (data.notifications || []).map(toNotice)), [uid, version], active);
  const [open, setOpen] = useState<ScoutPlayer | null>(null);
  const name = first(user.full_name, user.name) || 'Scout';
  const data = profile.data?.profile;
  const plan = data?.subscription ? 'active' : String(data?.subscription_status || user.subscription_status || 'trial').toLowerCase();

  return (
    <>
      <div class="sc-banner">
        <Avatar name={name} photo={first(data?.avatar, data?.photo_url, user.avatar)} size={64} />
        <div class="sc-banner__main">
          <h1>Welcome back, {name.split(' ')[0]}</h1>
          <p>{[first(data?.role_in_org), first(data?.affiliated_club), first(data?.operating_region)].filter(Boolean).join(' · ') || 'Search verified players and clubs, build your watchlist and write scouting reports.'}</p>
        </div>
        <Tag tone={plan === 'active' ? 'green' : 'amber'} icon="fa-crown">{titleCase(plan)} plan</Tag>
      </div>

      <div class="metrics-grid sc-metrics">
        <Metric label="On your watchlist" value={watchlist ? watchlist.length : '—'} icon="fa-star" onClick={() => goTab('watchlist')} />
        <Metric label="Reports written" value={reports.data ? reports.data.length : '—'} icon="fa-file-lines" onClick={() => goTab('reports')} />
        <Metric label="In comparison" value={compare.length} icon="fa-scale-balanced" onClick={() => goTab('compare')} />
        <Metric label="Tokens" value={data ? Number(data.token_balance || 0).toLocaleString() : '—'} icon="fa-coins" hint={data?.token_expiry ? `Expire ${formatDate(data.token_expiry)}` : undefined} onClick={() => openWizard('TOKEN_PURCHASE')} />
      </div>

      <div class="sc-columns">
        <div class="card">
          <SectionHead title="Watchlist" icon="fa-star"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('watchlist')}>View all</button></SectionHead>
          {watchlist === null ? (
            watchError ? <EmptyState compact tone="error" title="Your watchlist could not be loaded" hint={watchError} onRetry={reloadWatchlist} /> : <p class="sc-muted">Loading your watchlist…</p>
          ) : watchlist.length ? (
            <ul class="sc-list">
              {watchlist.slice(0, 6).map((entry) => (
                <li key={entry.player.id}>
                  <Avatar name={entry.player.name} photo={entry.player.photo} size={36} />
                  <span class="sc-list__main"><strong>{entry.player.name}</strong><span>{[entry.player.position, entry.player.club || 'No club'].filter(Boolean).join(' · ')}</span></span>
                  <button type="button" class="btn btn-outline btn-sm" onClick={() => setOpen(entry.player)}>View</button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon="fa-star" title="No players on your watchlist yet" hint="Tap the star on a player to follow them.">
              <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('players')}>Find players</button>
            </EmptyState>
          )}
        </div>
        <div class="card">
          <SectionHead title="Recent reports" icon="fa-file-lines"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('reports')}>View all</button></SectionHead>
          <Loadable state={reports} label="Reports">
            {(rows) => (rows.length ? (
              <ul class="sc-list">
                {rows.slice(0, 6).map((report) => (
                  <li key={report.id}>
                    <span class="sc-list__main"><strong>{report.title}</strong><span>{titleCase(report.type)} · {formatDate(report.createdAt)}</span></span>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('reports', report.id)}>Open</button>
                  </li>
                ))}
              </ul>
            ) : <EmptyState compact icon="fa-file-lines" title="No reports yet" hint="Open a player and choose Write report." />)}
          </Loadable>
        </div>
      </div>

      <div class="card">
        <SectionHead title="Latest notifications" icon="fa-bell"><button type="button" class="btn btn-ghost btn-sm" onClick={() => goTab('notifications')}>View all</button></SectionHead>
        <Loadable state={notices} label="Notifications">
          {(rows) => (rows.length ? (
            <ul class="sc-list">
              {rows.slice(0, 5).map((notice) => (
                <li key={notice.id}>
                  <span class="sc-list__main"><strong>{notice.title}</strong><span>{notice.message}</span></span>
                  <span class="sc-muted">{timeAgo(notice.createdAt)}</span>
                  {!notice.read ? <Tag tone="blue">New</Tag> : null}
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="fa-bell-slash" title="No notifications yet" />)}
        </Loadable>
      </div>
      {open ? <PlayerSheet player={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
