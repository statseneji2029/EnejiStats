/** Overview — what needs the supervisor now, today's numbers and the team's review record. */
import { financeApi, operationsApi } from '../api';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { Metric, SectionHead, Stale, Tag } from '../components/Shared';
import { fixtureName, formatDate, formatDateTime, formatTime, naira, place, plural } from '../lib/format';
import { useLoad } from '../state/useLoad';
import { useSupervisor } from '../state/useSupervisor';
import Countdown from '../components/Countdown';

export default function OverviewTab({ active }: { active: boolean }) {
  const { uid, versions, goTab } = useSupervisor();
  const overview = useLoad((signal) => operationsApi.overview(uid, signal),
    [uid, versions.monitoring, versions.assignments, versions.matches, versions.reviews, versions.team], active);
  const money = useLoad((signal) => financeApi.earnings(uid, signal), [uid, versions.earnings, versions.reviews], active);
  const data = overview.data;

  if (!data) {
    if (overview.error) return <div class="card"><EmptyState tone="error" title="The overview could not be loaded" hint={overview.error} onRetry={overview.reload} /></div>;
    return <EnejiLoader label="Loading your overview…" />;
  }
  const { counts, quality, alerts, upcoming } = data;

  return (
    <>
      {overview.error ? <Stale error={overview.error} onRetry={overview.reload} /> : null}

      <div class="metrics-grid sv-metrics">
        <Metric icon="fa-satellite-dish" label="Tracking now" value={counts.live} tone={counts.live ? 'live' : undefined} onClick={() => goTab('live')} />
        <Metric icon="fa-futbol" label="Matches today" value={counts.matches_today} onClick={() => goTab('matches')} />
        <Metric icon="fa-user-plus" label="Need an officer" value={counts.waiting_officer} tone={counts.waiting_officer ? 'alert' : undefined} onClick={() => goTab('matches', 'all:awaiting_officer')} />
        <Metric icon="fa-hourglass-half" label="Not yet accepted" value={counts.unaccepted} onClick={() => goTab('matches', 'all:assigned')} />
        <Metric icon="fa-clipboard-list" label="Open assignments" value={counts.open} onClick={() => goTab('matches', 'all')} />
        <Metric icon="fa-clipboard-check" label="Awaiting your review" value={quality.pending} tone={quality.pending ? 'alert' : undefined} onClick={() => goTab('review', 'pending')} />
        <Metric icon="fa-users" label="Officers online" value={`${counts.online}/${counts.team}`} hint={`Team limit ${counts.team_limit}`} onClick={() => goTab('team')} />
        <Metric icon="fa-wallet" label="Available to withdraw" value={money.data ? naira(money.data.available_amount) : '…'} hint={money.error ? 'Could not be loaded' : undefined} onClick={() => goTab('earnings')} />
      </div>

      <div class="sv-columns">
        <div class="card">
          <SectionHead icon="fa-triangle-exclamation" title="Needs attention" note={alerts.length ? plural(alerts.length, 'item') : undefined} />
          {alerts.length === 0
            ? <EmptyState icon="fa-circle-check" title="Nothing needs you right now" hint="Problems with officers, venues or unfilled requests appear here." />
            : (
              <ul class="sv-alerts">
                {alerts.map((alert, index) => (
                  <li key={index}>
                    <button type="button" class={`sv-alert sv-alert--${alert.level}`} onClick={() => goTab(alert.view, alert.view === 'matches' && alert.match_id ? `match:${alert.match_id}` : '')}>
                      <i class={`fas ${alert.level === 'fail' ? 'fa-circle-exclamation' : 'fa-triangle-exclamation'}`} aria-hidden="true"></i>
                      <span><strong>{alert.title}</strong><span>{alert.detail}</span></span>
                      <i class="fas fa-chevron-right" aria-hidden="true"></i>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div class="sv-stack">
          <div class="card">
            <SectionHead icon="fa-calendar-day" title="Upcoming matches" />
            {upcoming.length === 0
              ? <EmptyState compact icon="fa-calendar-xmark" title="No upcoming matches" hint="Matches the admin puts under you appear here." />
              : upcoming.map((match) => (
                <button type="button" key={match.match_id} class="sv-upcoming" onClick={() => goTab('matches', `match:${match.match_id}`)}>
                  <span class="sv-upcoming__date"><strong>{formatDate(match.match_date)}</strong><span>{formatTime(match.match_time)}</span></span>
                  <span class="sv-upcoming__main">
                    <strong>{fixtureName(match)}</strong>
                    <span>{place(match.venue, match.venue_state) || 'Venue not set'}</span>
                    <span class="sv-chips">
                      {match.coverage?.officers ? <Tag tone="green" icon="fa-user-check">{plural(match.coverage.officers, 'officer')}</Tag> : <Tag tone="red" icon="fa-user-slash">No officer</Tag>}
                      {match.coverage?.waiting ? <Tag tone="amber">{match.coverage.waiting} waiting</Tag> : null}
                      {match.kickoff ? <Countdown to={match.kickoff} compact label={match.coverage?.waiting ? 'Assign within' : 'Kick-off in'} doneLabel="Kicked off" title={match.coverage?.waiting ? 'Requests are waiting for an officer' : 'Kick-off'} detail={match.coverage?.waiting ? 'Assign an officer now: they must accept at least 2 hours before kick-off, and a request with no officer at kick-off is cancelled and refunded.' : 'Every request on this match has an officer. Officers are due at the venue 30 minutes before kick-off and the match clock unlocks at kick-off.'} /> : null}
                    </span>
                  </span>
                </button>
              ))}
          </div>

          <div class="card">
            <SectionHead icon="fa-scale-balanced" title="Review record" note="Calculated from your officers' submissions" />
            <dl class="kv-grid">
              <dt class="kv-k">Submissions</dt><dd class="kv-v">{quality.submissions}</dd>
              <dt class="kv-k">Approved</dt><dd class="kv-v">{quality.approved}</dd>
              <dt class="kv-k">Sent back</dt><dd class="kv-v">{quality.returned}</dd>
              <dt class="kv-k">Approval rate</dt><dd class="kv-v">{quality.approval_rate === null ? 'No decisions yet' : `${quality.approval_rate}%`}</dd>
              <dt class="kv-k">Average review time</dt><dd class="kv-v">{quality.average_review_hours === null ? 'No decisions yet' : `${quality.average_review_hours} h`}</dd>
              <dt class="kv-k">Oldest waiting</dt><dd class="kv-v">{quality.oldest_pending ? formatDateTime(quality.oldest_pending) : 'Nothing waiting'}</dd>
            </dl>
          </div>
        </div>
      </div>
    </>
  );
}
