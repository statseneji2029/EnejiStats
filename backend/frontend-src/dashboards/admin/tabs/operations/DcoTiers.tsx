/** DCO tiers — every data collection officer with their tier. The pay rate of each tier is edited in Settings. */
import { useMemo, useState } from 'preact/hooks';
import { opsApi } from '../../api';
import DataTable from '../../components/DataTable';
import { Chips, Identity, Kpi, Live, RefreshButton, Section, StatusBadge } from '../../components/ui';
import { fmtCount, fmtDate, listOf, personName, pick, toNumber } from '../../lib/format';
import { useAction, useAdmin, useDebounced, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Filter = '0' | '1' | '2' | '3';
const tierOf = (row: Dict) => Math.min(3, Math.max(1, toNumber(row.tier, 1)));
const idOf = (row: Dict) => String(pick(row, ['dco_id', 'scout_id', 'user_id', '_id']));

export default function DcoTiers({ active }: { active: boolean }) {
  const { toast, goTab } = useAdmin();
  const [filter, setFilter] = useState<Filter>('0');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim().toLowerCase(), 200);
  const { busy, run } = useAction(toast);
  const { data, loading, error, reload } = useLoad<Dict[]>(async (signal) => listOf<Dict>(await opsApi.tiers(signal), ['dcos']), [], active);

  const all = data ?? [];
  const counts = useMemo(() => [1, 2, 3].map((tier) => all.filter((row) => tierOf(row) === tier).length), [all]);
  const rows = useMemo(() => all.filter((row) => (filter === '0' || tierOf(row) === Number(filter))
    && (!term || [personName(row, ''), row.email, idOf(row), row.state].filter(Boolean).join(' ').toLowerCase().includes(term))), [all, filter, term]);

  const setTier = async (row: Dict, tier: number) => {
    if (await run(`${idOf(row)}:${tier}`, () => opsApi.setTier(idOf(row), tier), `${personName(row)} moved to Tier ${tier}.`)) reload();
  };

  return (
    <div class="stack">
      <div class="kpi-grid kpi-grid--4">
        <Kpi label="All DCOs" value={fmtCount(all.length)} icon="fa-clipboard-list" tone="blue" onClick={() => setFilter('0')} />
        {[1, 2, 3].map((tier) => <Kpi key={tier} label={`Tier ${tier}`} value={fmtCount(counts[tier - 1])} icon="fa-layer-group" tone={tier === 3 ? 'gold' : tier === 2 ? 'green' : 'violet'} onClick={() => setFilter(String(tier) as Filter)} />)}
      </div>
      <Section title="DCO tiers" icon="fa-layer-group" note="A higher tier earns a higher rate per assignment."
        actions={<><RefreshButton onClick={reload} busy={loading} /><button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('settings', 'rates')}><i class="fas fa-sliders" aria-hidden="true"></i> Edit tier pay rates</button></>}>
        <Chips<Filter> label="Tier" active={filter} onChange={setFilter} items={[{ id: '0', label: 'All tiers' }, { id: '1', label: 'Tier 1' }, { id: '2', label: 'Tier 2' }, { id: '3', label: 'Tier 3' }]} />
        <div class="toolbar">
          <div class="toolbar__search">
            <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
            <input type="search" value={search} placeholder="Search DCO by name, email, ID or state" aria-label="Search DCOs" onInput={(event) => setSearch(event.currentTarget.value)} />
          </div>
        </div>
        <Live loading={loading} error={error} onRetry={reload} label="Loading DCOs…" hasData={!!data}>
          <DataTable<Dict> caption="DCO tiers" tableClass="ad-table" rows={rows} pageSize={20} resetKey={`${filter}:${term}`} rowKey={idOf}
            emptyIcon="fa-clipboard-list" emptyTitle="No DCOs match these filters"
            columns={[
              { key: 'dco', header: 'DCO', render: (row) => <Identity name={personName(row, 'Unnamed')} sub={<span class="ad-mono">{idOf(row)}</span>} tone="gold" /> },
              { key: 'location', header: 'Location', render: (row) => [row.lga || row.city, row.state, row.country].filter(Boolean).join(', ') || '—' },
              { key: 'joined', className: 'nowrap', header: 'Joined', render: (row) => fmtDate(row.created_at) },
              { key: 'status', className: 'nowrap', header: 'Status', render: (row) => <StatusBadge value={row.is_active === false ? 'suspended' : row.approval_status || 'active'} /> },
              { key: 'tier', header: 'Tier', render: (row) => (
                <div class="seg" role="group" aria-label={`Tier of ${personName(row)}`}>
                  {[1, 2, 3].map((tier) => (
                    <button key={tier} type="button" class={`seg__btn${tierOf(row) === tier ? ' seg__btn--on' : ''}`} aria-pressed={tierOf(row) === tier} disabled={!!busy || tierOf(row) === tier} onClick={() => setTier(row, tier)}>
                      {busy === `${idOf(row)}:${tier}` ? <i class="fas fa-spinner fa-spin" aria-hidden="true"></i> : tier}
                    </button>
                  ))}
                </div>
              ) },
            ]} />
        </Live>
      </Section>
    </div>
  );
}
