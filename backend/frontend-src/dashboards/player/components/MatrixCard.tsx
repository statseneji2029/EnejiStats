/** MatrixCard — per-match statistics grouped by category, ordered for the player's position. */
import type { StatBlock } from '../types';
import type { PositionGroup } from '../lib/format';
import { getStatSchema, getStatValue, type PerfBadge } from '../lib/matchStats';
import EmptyState from './EmptyState';

export interface MatrixCardProps {
  title: string;
  stats: StatBlock;
  posGroup?: PositionGroup;
  performanceBadge?: PerfBadge | null;
  goalBreakdown?: { header?: number; shot?: number; penalty?: number } | null;
}

export default function MatrixCard({ title, stats, posGroup = 'Outfield', performanceBadge, goalBreakdown }: MatrixCardProps) {
  const schema = getStatSchema(posGroup, stats);
  const empty = schema.every((category) => category.fields.every((field) => getStatValue(stats, field) === 0));
  return (
    <div class="matrix-card">
      <div class="matrix-card-hd">
        <div class="matrix-card-title">{title}</div>
        {performanceBadge ? (
          <span class="matrix-badge" style={`background:${performanceBadge.bg};color:${performanceBadge.color};border-color:${performanceBadge.bg};`}>{performanceBadge.label}</span>
        ) : null}
      </div>
      <div class="matrix-card-body">
        {empty ? (
          <EmptyState compact icon="fa-chart-bar" title="No stats recorded for this match" hint="Submit a stats tracking request from Match Centre to begin" />
        ) : schema.map((category) => (
          <div key={category.id} class={`category-block category-${category.id}`}>
            <div class="cat-chip">{category.title}</div>
            <div class="fields-grid">
              {category.fields.map((field) => (
                <div key={field.key} class="stat-field">
                  <span class="label">{field.label}</span>
                  <span class="value">{getStatValue(stats, field)}</span>
                </div>
              ))}
            </div>
            {category.id === 'attack' && goalBreakdown ? (
              <div class="goal-breakdown-inline">
                <div class="goal-breakdown-inline-title"><i class="fas fa-futbol" aria-hidden="true"></i> Goal Breakdown</div>
                <div class="goal-breakdown-cells">
                  {([['Header', goalBreakdown.header], ['Shot', goalBreakdown.shot], ['Penalty', goalBreakdown.penalty]] as const).map(([label, value]) => (
                    <div key={label} class="goal-breakdown-cell">
                      <div class="goal-breakdown-cell-val">{value || 0}</div>
                      <div class="goal-breakdown-cell-label">{label}</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
