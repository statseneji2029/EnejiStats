/** Pricing editors: subscription plans, token packages, token costs and staff pay rates. */
import { useState } from 'preact/hooks';
import { fmtCount, formatMoney, human } from '../../lib/format';
import type { Dict } from '../../types';
import { getIn, Group, isNumber, LEVEL_ROWS, LEVELS, levelLabel, Matrix, NumCell, PLAN_COLUMNS, TIERS, type EditorProps } from './shared';

const TIER_COLUMNS = TIERS.map((tier) => ({ key: tier, label: human(tier).replace(/(\d)/, ' $1') }));
const RATE_ROWS = [...LEVEL_ROWS.map((row) => ({ key: row.key as string, label: `Player · ${row.label}` })), { key: 'club', label: 'Club (team stats)' }];

/* ── Subscriptions ──────────────────────────────────────────── */
export function SubscriptionPricing({ draft, change }: EditorProps) {
  const pricing = (draft.subscription_pricing ?? {}) as Dict;
  const broken = (prices: Dict | undefined, plan: string) => !!prices && isNumber(prices.monthly, 0) && ((plan === 'quarterly' && prices.quarterly >= prices.monthly * 3) || (plan === 'annual' && prices.annual >= prices.monthly * 12));
  const saving = (prices: Dict | undefined) => (prices && isNumber(prices.monthly, 1) && isNumber(prices.annual, 1) && prices.annual < prices.monthly * 12 ? <small class="row-note">Annual saves {Math.round((1 - prices.annual / (prices.monthly * 12)) * 100)}%</small> : null);
  return (
    <>
      <div class="info-note">Longer plans must be cheaper per month: quarterly below 3 × monthly and annual below 12 × monthly. Prices are in Naira before any country multiplier.</div>
      {(['player', 'club'] as const).map((role) => (
        <Group key={role} title={`${human(role)} subscriptions`} note={`One price per ${role} level.`}>
          <Matrix caption={`${human(role)} subscription prices`} corner="Level" rows={LEVEL_ROWS} columns={PLAN_COLUMNS} prefix="₦" min={1}
            read={(level, plan) => pricing[role]?.[level]?.[plan]} write={(level, plan, value) => change(['subscription_pricing', role, level, plan], value)}
            cellInvalid={(level, plan) => broken(pricing[role]?.[level], plan)} rowNote={(level) => saving(pricing[role]?.[level])} />
        </Group>
      ))}
      <Group title="Scout, agent and DCO subscriptions" note="These roles have one price list each.">
        <Matrix caption="Other role subscription prices" corner="Role" rows={[{ key: 'scout', label: 'Scout' }, { key: 'agent', label: 'Agent' }, { key: 'dco', label: 'DCO' }]} columns={PLAN_COLUMNS} prefix="₦" min={1}
          read={(role, plan) => pricing[role]?.[plan]} write={(role, plan, value) => change(['subscription_pricing', role, plan], value)}
          cellInvalid={(role, plan) => broken(pricing[role], plan)} rowNote={(role) => saving(pricing[role])} />
      </Group>
    </>
  );
}

/* ── Token packages ─────────────────────────────────────────── */
export function TokenPackages({ draft, change }: EditorProps) {
  const packages = (draft.token_packages ?? {}) as Dict<Dict<Dict[]>>;
  const [role, setRole] = useState('player');
  const [level, setLevel] = useState<string>('professional');
  const levelled = role === 'player' || role === 'club';
  const group = levelled ? level : 'default';
  const rows = (packages[role]?.[group] ?? []) as Dict[];
  const path = ['token_packages', role, group];
  const setRows = (next: Dict[]) => change(path, next);
  const patch = (index: number, key: string, value: unknown) => setRows(rows.map((row, at) => (at === index ? { ...row, [key]: value } : row)));
  const duplicate = (tokens: unknown) => rows.filter((row) => row.tokens === tokens).length > 1;
  const identical = levelled && LEVELS.every((item) => JSON.stringify(packages[role]?.[item]) === JSON.stringify(rows));

  return (
    <>
      <div class="toolbar">
        <div class="seg" role="group" aria-label="Role">
          {['player', 'club', 'scout', 'agent', 'dco'].map((item) => <button key={item} type="button" class={`seg__btn seg__btn--text${role === item ? ' seg__btn--on' : ''}`} aria-pressed={role === item} onClick={() => setRole(item)}>{item === 'dco' ? 'DCO' : human(item)}</button>)}
        </div>
        {levelled ? (
          <label class="toolbar__field">Level
            <select class="ad-select" value={level} onChange={(event) => setLevel(event.currentTarget.value)}>{LEVELS.map((item) => <option key={item} value={item}>{levelLabel(item)}</option>)}</select>
          </label>
        ) : null}
      </div>
      <Group title={`${role === 'dco' ? 'DCO' : human(role)} token packages${levelled ? ` — ${levelLabel(level)}` : ''}`} note="What this group sees when buying tokens. Each package needs a different token quantity.">
        <div class="table-scroll">
          <table class="price-table price-table--packages">
            <thead><tr><th scope="col">Label</th><th scope="col">Tokens</th><th scope="col">Price</th><th scope="col">Bonus tokens</th><th scope="col">Price per token</th><th scope="col"><span class="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index}>
                  <td><input class="text-cell" type="text" aria-label={`Package ${index + 1} label`} value={String(row.label ?? '')} maxLength={40} onInput={(event) => patch(index, 'label', event.currentTarget.value)} /></td>
                  <td><NumCell label={`Package ${index + 1} tokens`} value={row.tokens} integer min={1} invalid={duplicate(row.tokens)} onChange={(value) => patch(index, 'tokens', value)} /></td>
                  <td><NumCell label={`Package ${index + 1} price`} value={row.price} integer min={1} prefix="₦" onChange={(value) => patch(index, 'price', value)} /></td>
                  <td><NumCell label={`Package ${index + 1} bonus tokens`} value={row.bonus ?? 0} integer min={0} onChange={(value) => patch(index, 'bonus', value ? value : null)} /></td>
                  <td class="ad-muted">{isNumber(row.tokens, 1) && isNumber(row.price, 1) ? formatMoney(Math.round((row.price / (row.tokens + (isNumber(row.bonus, 0) ? row.bonus : 0))) * 100) / 100) : '—'}</td>
                  <td><button type="button" class="icon-btn icon-btn--danger" aria-label={`Remove package ${index + 1}`} disabled={rows.length <= 1} onClick={() => setRows(rows.filter((_, at) => at !== index))}><i class="fas fa-trash" aria-hidden="true"></i></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-outline btn-sm" onClick={() => setRows([...rows, { tokens: null, price: null, bonus: null, label: '' }])}><i class="fas fa-plus" aria-hidden="true"></i> Add package</button>
          {levelled ? <button type="button" class="btn btn-ghost btn-sm" disabled={identical} onClick={() => LEVELS.forEach((item) => change(['token_packages', role, item], JSON.parse(JSON.stringify(rows))))}><i class="fas fa-copy" aria-hidden="true"></i> {identical ? 'Same on every level' : `Copy to every ${role} level`}</button> : null}
        </div>
      </Group>
    </>
  );
}

/* ── Token costs ────────────────────────────────────────────── */
export function TokenCosts({ draft, change }: EditorProps) {
  const costs = (draft.token_costs ?? {}) as Dict;
  const registration = (draft.registration_costs ?? {}) as Dict;
  const bioUpdate = (draft.bio_update_costs ?? {}) as Dict;
  const roleCosts = (costs.role_costs ?? {}) as Dict<Dict<number>>;
  return (
    <>
      <Group title="Stats requests" note="Tokens reserved when a stats request is submitted, by the level of the player or club.">
        <Matrix caption="Stats request token costs" corner="Level" rows={LEVEL_ROWS} columns={[{ key: 'player_stats', label: 'Player request' }, { key: 'club_stats', label: 'Club request' }]}
          read={(level, kind) => costs[kind]?.[level]} write={(level, kind, value) => change(['token_costs', kind, level], value)} />
      </Group>
      <Group title="Match requests" note="Whole tokens charged to the club that sends a match request and to the club that accepts it.">
        <Matrix caption="Match request token costs" corner="Level" rows={LEVEL_ROWS} columns={[{ key: 'send', label: 'Sending club' }, { key: 'accept', label: 'Accepting club' }]} integer
          read={(level, side) => costs.match_request?.[side]?.[level]} write={(level, side, value) => change(['token_costs', 'match_request', side, level], value)} />
      </Group>
      <Group title="Add-ons and other actions">
        <div class="field-grid">
          <label class="mini-field"><span>Club match tracking</span><NumCell label="Club match tracking tokens" value={costs.flat?.club_match} onChange={(value) => change(['token_costs', 'flat', 'club_match'], value)} /></label>
          <label class="mini-field"><span>Heatmap add-on</span><NumCell label="Heatmap add-on tokens" value={costs.flat?.heatmap_addon} onChange={(value) => change(['token_costs', 'flat', 'heatmap_addon'], value)} /></label>
          {Object.entries(roleCosts).flatMap(([role, table]) => Object.keys(table ?? {}).map((action) => (
            <label key={`${role}:${action}`} class="mini-field"><span>{role === 'dco' ? 'DCO' : human(role)} · {human(action)} action</span><NumCell label={`${role} ${action} tokens`} value={table[action]} onChange={(value) => change(['token_costs', 'role_costs', role, action], value)} /></label>
          )))}
        </div>
      </Group>
      <Group title="Registration" note="Tokens charged when a player or club registers, by level.">
        <Matrix caption="Registration token costs" corner="Level" rows={LEVEL_ROWS} columns={[{ key: 'player', label: 'Player' }, { key: 'club', label: 'Club' }]}
          read={(level, role) => registration[role]?.[level]} write={(level, role, value) => change(['registration_costs', role, level], value)} />
      </Group>
      <Group title="Bio update" note="Tokens a data officer pays to update the bio and achievements of a registered player or club, by level. Use 0 for a free update.">
        <Matrix caption="Bio update token costs" corner="Level" rows={LEVEL_ROWS} columns={[{ key: 'player', label: 'Player bio' }, { key: 'club', label: 'Club bio' }]}
          read={(level, role) => bioUpdate[role]?.[level]} write={(level, role, value) => change(['bio_update_costs', role, level], value)} />
      </Group>
    </>
  );
}

/* ── Staff pay rates ────────────────────────────────────────── */
export function PayRates({ draft, change }: EditorProps) {
  return (
    <>
      <div class="info-note">What field staff earn per completed assignment, in Naira, by their tier and the level of the work. A DCO's tier is set in Operations → DCO tiers.</div>
      {([['dco_rates', 'DCO pay per assignment'], ['supervisor_rates', 'Supervisor pay per assignment']] as const).map(([field, title]) => (
        <Group key={field} title={title}>
          <Matrix caption={title} corner="Work" rows={RATE_ROWS} columns={TIER_COLUMNS} prefix="₦"
            read={(work, tier) => getIn(draft, [field, tier, work])} write={(work, tier, value) => change([field, tier, work], value)} />
        </Group>
      ))}
      <Group title="Platform fee" note="Percentage kept by the platform on payouts.">
        <label class="mini-field mini-field--narrow"><span>Platform fee (%)</span><NumCell label="Platform fee percent" value={draft.platform_fee_percent} min={0} max={100} step={0.1} onChange={(value) => change(['platform_fee_percent'], value)} /></label>
        <small class="field-hint">Currently {fmtCount(draft.platform_fee_percent)}% of each payout.</small>
      </Group>
    </>
  );
}
