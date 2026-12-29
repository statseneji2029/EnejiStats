/** Overview — what needs attention across content, competitions and support, plus the activity log. */
import { coApi } from '../api';
import EmptyState from '../components/EmptyState';
import { Avatar, Loadable, Metric, SectionHead } from '../components/ui';
import { first, titleCase } from '../lib/format';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

const ICONS: Record<string, string> = { page: 'fa-file-pen', comp: 'fa-trophy', competition: 'fa-trophy', announcement: 'fa-bullhorn', ann: 'fa-bullhorn', settings: 'fa-gear', login: 'fa-right-to-bracket' };

export default function OverviewTab({ active }: { active: boolean }) {
  const { user, goTab, version } = useDash();
  const overview = useLoad((signal) => coApi.overview(signal), [version], active);
  const activity = useLoad((signal) => coApi.activity(signal), [version], active);
  const name = first(user.name, user.full_name) || 'Officer';

  return (
    <>
      <div class="co-banner">
        <Avatar name={name} photo={first(user.photo, user.avatar)} size={64} />
        <div class="co-banner__main">
          <h1>Welcome back, {name.split(' ')[0]}</h1>
          <p>Keep the public website current, publish competitions and reach every user with announcements.</p>
        </div>
      </div>
      <Loadable state={overview} label="Overview">
        {(data) => (
          <div class="metrics-grid co-metrics">
            <Metric label="Pages last updated" value={<span style="font-size:1rem;">{data.pagesLastUpdated || '—'}</span>} icon="fa-file-pen" onClick={() => goTab('pages')} />
            <Metric label="Open competitions" value={data.activeCompetitions} icon="fa-trophy" tone="good" hint={`${data.totalCompetitions} in total`} onClick={() => goTab('competitions')} />
            <Metric label="Support tickets today" value={data.careToday} icon="fa-headset" onClick={() => goTab('care')} />
            <Metric label="Tickets waiting" value={data.carePending} icon="fa-hourglass-half" tone={data.carePending ? 'alert' : undefined} onClick={() => goTab('care')} />
          </div>
        )}
      </Loadable>
      <div class="card">
        <SectionHead title="Quick actions" icon="fa-bolt" />
        <div class="btn-row">
          <button type="button" class="btn btn-primary" onClick={() => goTab('pages')}><i class="fas fa-file-pen" aria-hidden="true"></i> Edit website pages</button>
          <button type="button" class="btn btn-outline" onClick={() => goTab('competitions', 'new')}><i class="fas fa-plus" aria-hidden="true"></i> New competition</button>
          <button type="button" class="btn btn-outline" onClick={() => goTab('announcements')}><i class="fas fa-bullhorn" aria-hidden="true"></i> Send announcement</button>
          <button type="button" class="btn btn-ghost" onClick={() => goTab('analytics')}><i class="fas fa-chart-column" aria-hidden="true"></i> View analytics</button>
        </div>
      </div>
      <div class="card">
        <SectionHead title="Recent activity" icon="fa-clock-rotate-left" note="Changes made from the communications dashboard." />
        <Loadable state={activity} label="Activity">
          {(rows) => (rows.length ? (
            <ul class="co-list" style="list-style:none;">
              {rows.slice(0, 20).map((row) => (
                <li key={row.id} class="co-row">
                  <i class={`fas ${ICONS[row.type] ?? 'fa-circle-dot'}`} aria-hidden="true" style="color:var(--primary);width:18px;text-align:center;"></i>
                  <span class="co-row__main"><span class="co-row__title" style="font-size:.86rem;">{row.desc}</span><span class="co-muted">{titleCase(row.type)}</span></span>
                  <span class="co-muted">{row.time}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState compact icon="fa-clock-rotate-left" title="No activity recorded yet" hint="Page edits, competitions and announcements are listed here as you make them." />)}
        </Loadable>
      </div>
    </>
  );
}
