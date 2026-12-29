// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/** Stats tab components — radar chart, metric breakdown and stat matrix card. The heatmap lives in components/Heatmap.tsx. */
import {
  getTrackerMetricValue, trackerMetricHasData, statFieldHasData, getStatSchema, getStatValue,
} from './engine';

// ── RADAR CHART ──
export function RadarChart({ data, labels, size = 180 }) {
  const cx = size/2, cy = size/2, r = size*0.38, n = labels.length;
  const gridPts = (scale) => Array.from({length:n},(_,i)=>{ const a=(Math.PI*2*i/n)-Math.PI/2; return `${cx+r*scale*Math.cos(a)},${cy+r*scale*Math.sin(a)}`; }).join(' ');
  const dataPts = data.map((v,i) => { const a=(Math.PI*2*i/n)-Math.PI/2; return [cx+r*(v/10)*Math.cos(a), cy+r*(v/10)*Math.sin(a)]; });
  const labelPts = Array.from({length:n},(_,i) => { const a=(Math.PI*2*i/n)-Math.PI/2; return [cx+(r+18)*Math.cos(a), cy+(r+18)*Math.sin(a)]; });
  return <svg width={size+60} height={size+40} viewBox={`0 0 ${size+60} ${size+40}`} style="overflow:visible;">
    <g transform="translate(30,20)">
      {[0.2,0.4,0.6,0.8,1].map(s => <polygon key={s} points={gridPts(s)} fill="none" stroke="#e2e8f0" stroke-width="1" />)}
      {Array.from({length:n},(_,i) => { const a=(Math.PI*2*i/n)-Math.PI/2; return <line key={i} x1={cx} y1={cy} x2={cx+r*Math.cos(a)} y2={cy+r*Math.sin(a)} stroke="#e2e8f0" stroke-width="1" />; })}
      <polygon points={dataPts.map(p=>p.join(',')).join(' ')} fill="rgba(0,74,173,0.15)" stroke="var(--primary)" stroke-width="2" />
      {dataPts.map((p,i) => <circle key={i} cx={p[0]} cy={p[1]} r="4" fill="var(--primary)" />)}
      {labelPts.map((p,i) => <text key={i} x={p[0]} y={p[1]} text-anchor="middle" dominant-baseline="middle" class="radar-label">{labels[i]}</text>)}
    </g>
  </svg>;
}

// ── MATRIX CARD ──
export const normalizeMetricBreakdown = (source) => source && typeof source === 'object' ? source : {};
export const metricBreakdownFor = (breakdown, metricKey) => normalizeMetricBreakdown(breakdown)[metricKey] || null;
export const metricBreakdownEntries = (breakdown, metricKey) => {
  const row = metricBreakdownFor(breakdown, metricKey);
  if (!row) return [];
  const values = row.sub_keys && Object.keys(row.sub_keys).length ? row.sub_keys : row.value_types || {};
  return Object.values(values).filter(item => item && Number(item.count || 0) > 0);
};
export const metricBreakdownLabel = (item) => item?.label || String(item?.key || '').replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
export const MetricBreakdown = ({ breakdown, metricKey }) => {
  const row = metricBreakdownFor(breakdown, metricKey);
  if (!row || !Number(row.total || 0)) return null;
  const outcomeKeys = Object.keys(row.outcomes || {});
  const entries = metricBreakdownEntries(breakdown, metricKey);
  const showOutcomeTotals = outcomeKeys.filter(key => !['success','successful','failure','unsuccessful'].includes(key));
  const hasOutcomeTotals = Boolean(row.success || row.failure || showOutcomeTotals.length);
  return <div class="metric-breakdown" aria-label={`${metricBreakdownLabel(row)} breakdown`}>
      {hasOutcomeTotals ? <div class="metric-breakdown-summary">
        {(row.success || row.failure) ? <span class="metric-breakdown-pill success" title={`Successful: ${row.success || 0}`}><span class="metric-result-icon success" aria-label={`Successful: ${row.success || 0}`}>{row.success || 0}</span></span> : ''}
        {(row.success || row.failure) ? <span class="metric-breakdown-pill failure" title={`Failed: ${row.failure || 0}`}><span class="metric-result-icon failure" aria-label={`Failed: ${row.failure || 0}`}>{row.failure || 0}</span></span> : ''}
        {showOutcomeTotals.map(key=><span key={`outcome-${key}`} class="metric-breakdown-pill"><strong>{metricBreakdownLabel(row.outcomes[key])}</strong> {row.outcomes[key].count}</span>)}
      </div> : ''}
      {entries.length>0 && <div class="metric-breakdown-details">{entries.map(item=><div key={item.key} class="metric-breakdown-detail">
          <span class="metric-breakdown-detail-label">{metricBreakdownLabel(item)}</span>
          <span class="metric-breakdown-subpill">{item.count}</span>
          {(item.success !== undefined && item.failure !== undefined && (item.success || item.failure)) ? <>
            <span class="metric-result-icon success" title={`Successful: ${item.success || 0}`} aria-label={`Successful: ${item.success || 0}`}>{item.success || 0}</span>
            <span class="metric-result-icon failure" title={`Failed: ${item.failure || 0}`} aria-label={`Failed: ${item.failure || 0}`}>{item.failure || 0}</span>
          </> : ''}
        </div>)}
      </div>}
    </div>;
};

export function MatrixCard({ title, performanceBadge, stats, filterCat, goalBreakdown, posGroup = 'Outfield', availableKeys = null, playerCategory = 'professional', metricBreakdown = null }) {
  const schema = getStatSchema(posGroup, stats, availableKeys, playerCategory);
  const filtered = (filterCat === 'all' ? schema : schema.filter(s => s.id === filterCat));
  return <div class="matrix-card">
      <div class="matrix-card-hd">
        <div class="matrix-card-title">{title}</div>
        {performanceBadge ? <span class="matrix-badge" style={`background:${performanceBadge.bg||'#fff'};color:${performanceBadge.color||'#475569'};border-color:${performanceBadge.bg||'#e2e8f0'};`}>{performanceBadge.label}</span> : ''}
      </div>
      <div class="matrix-card-body">
        {filtered.map(cat => <div key={cat.id} class={`category-block category-${cat.id}`}>
            <div class="cat-chip">{cat.title}</div>
            <div class="fields-grid">
              {cat.fields.filter(f => f.metricKey
                ? trackerMetricHasData(stats, f.metricKey, availableKeys)
                : statFieldHasData(stats, f, availableKeys)
              ).map(f => <div key={f.key} class="stat-field">
                  <div class="stat-field-head">
                    <span class="label">{f.label}</span>
                    <span class="value">{f.metricKey ? getTrackerMetricValue(stats, f.metricKey) : getStatValue(stats, f)}</span>
                  </div>
                  {f.metricKey && metricBreakdown ? <MetricBreakdown breakdown={metricBreakdown} metricKey={f.metricKey} /> : ''}
                </div>)}
            </div>

          </div>)}
        {filtered.length === 0 && <div class="visible-stat-empty"><i class="fas fa-chart-bar"></i><div>No stats data yet</div><div style="font-size:0.75rem;">Only submitted fields are shown here.</div></div>}
      </div>
    </div>;
}
