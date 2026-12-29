/** Analytics — page views, competition interest and support workload, as recorded by the server. */
import { coApi } from '../api';
import EmptyState from '../components/EmptyState';
import { Loadable, Metric, SectionHead } from '../components/ui';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';

function Bars({ rows, unit }: { rows: { label: string; value: number; extra?: string }[]; unit: string }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div class="co-bars">
      {rows.map((row) => (
        <div class="co-bar" key={row.label}>
          <span>{row.label}</span>
          <span class="co-bar__track" role="img" aria-label={`${row.value} ${unit}`}><span class="co-bar__fill" style={`display:block;width:${Math.round((row.value / max) * 100)}%;`}></span></span>
          <b>{row.value.toLocaleString()}{row.extra ? <span class="co-muted"> {row.extra}</span> : null}</b>
        </div>
      ))}
    </div>
  );
}

export default function AnalyticsTab({ active }: { active: boolean }) {
  const { version } = useDash();
  const analytics = useLoad((signal) => coApi.analytics(signal), [version], active);
  return (
    <Loadable state={analytics} label="Analytics">
      {(data) => {
        const views = data.pages.reduce((sum, row) => sum + (Number(row.views) || 0), 0);
        const rate = data.support.total ? Math.round((data.support.resolved / data.support.total) * 100) : null;
        return (
          <>
            <div class="metrics-grid co-metrics">
              <Metric label="Page views recorded" value={views.toLocaleString()} icon="fa-eye" />
              <Metric label="Support tickets" value={data.support.total} icon="fa-ticket" />
              <Metric label="Resolved" value={rate === null ? '—' : `${rate}%`} icon="fa-circle-check" tone="good" hint={`${data.support.resolved} of ${data.support.total}`} />
              <Metric label="Average handling time" value={<span style="font-size:1.1rem;">{data.support.avgDuration}</span>} icon="fa-stopwatch" />
            </div>
            <div class="co-columns">
              <div class="card">
                <SectionHead title="Page views" icon="fa-file-lines" />
                {data.pages.length ? <Bars unit="views" rows={data.pages.map((row) => ({ label: row.page, value: Number(row.views) || 0 }))} /> : <EmptyState compact icon="fa-chart-simple" title="No page views recorded yet" />}
              </div>
              <div class="card">
                <SectionHead title="Competitions" icon="fa-trophy" note="Views and registered teams." />
                {data.competitions.length ? <Bars unit="views" rows={data.competitions.map((row) => ({ label: row.name, value: Number(row.views) || 0, extra: `· ${Number(row.regs) || 0} teams` }))} /> : <EmptyState compact icon="fa-trophy" title="No competitions yet" />}
              </div>
            </div>
            <div class="co-columns">
              <div class="card">
                <SectionHead title="Support outcome" icon="fa-headset" />
                <Bars unit="tickets" rows={[{ label: 'Resolved', value: data.support.resolved }, { label: 'Open', value: data.support.unresolved }, { label: 'Escalated', value: data.support.escalated }]} />
              </div>
              <div class="card">
                <SectionHead title="What customers ask about" icon="fa-tags" />
                {data.support.byCategory.length ? <Bars unit="tickets" rows={data.support.byCategory.map((row) => ({ label: String(row.cat), value: Number(row.count) || 0 }))} /> : <EmptyState compact icon="fa-tags" title="No ticket topics recorded yet" />}
              </div>
            </div>
          </>
        );
      }}
    </Loadable>
  );
}
