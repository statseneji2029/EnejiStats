/**
 * Checks run before pricing is sent to the server. They mirror the server's
 * own validators (pricing_routes.py, pricing_module._assert_price_invariants),
 * so the administrator sees what to fix without a failed save.
 */
import type { Dict } from '../../types';
import { isNumber, LEVELS, levelLabel, PLANS, TIERS } from './shared';
import { human } from '../../lib/format';

const planProblems = (label: string, prices: Dict | undefined): string[] => {
  const out: string[] = [];
  if (!prices) return [`${label}: prices are missing`];
  for (const plan of PLANS) if (!isNumber(prices[plan], 0) || prices[plan] <= 0) out.push(`${label}: ${plan} price must be more than 0`);
  if (out.length) return out;
  if (prices.quarterly >= prices.monthly * 3) out.push(`${label}: quarterly must be less than 3 × monthly`);
  if (prices.annual >= prices.monthly * 12) out.push(`${label}: annual must be less than 12 × monthly`);
  return out;
};

export const subscriptionProblems = (pricing: Dict): string[] => {
  const out: string[] = [];
  for (const role of ['player', 'club']) for (const level of LEVELS) out.push(...planProblems(`${human(role)} · ${levelLabel(level)}`, pricing?.[role]?.[level]));
  for (const role of ['scout', 'agent', 'dco']) out.push(...planProblems(role === 'dco' ? 'DCO' : human(role), pricing?.[role]));
  return out;
};

export const packageProblems = (packages: Dict): string[] => {
  const out: string[] = [];
  Object.entries(packages ?? {}).forEach(([role, groups]) => Object.entries((groups ?? {}) as Dict<Dict[]>).forEach(([level, rows]) => {
    const where = `${human(role)}${level === 'default' ? '' : ` · ${levelLabel(level)}`}`;
    if (!Array.isArray(rows) || !rows.length) { out.push(`${where}: add at least one package`); return; }
    const seen = new Set<number>();
    rows.forEach((row, index) => {
      if (!isNumber(row.tokens, 1) || !Number.isInteger(row.tokens)) out.push(`${where}: package ${index + 1} needs a whole number of tokens`);
      else if (seen.has(row.tokens)) out.push(`${where}: two packages have ${row.tokens} tokens`);
      else seen.add(row.tokens);
      if (!isNumber(row.price, 1) || !Number.isInteger(row.price)) out.push(`${where}: package ${index + 1} needs a whole-Naira price above 0`);
      if (row.bonus !== null && row.bonus !== undefined && !isNumber(row.bonus, 0)) out.push(`${where}: package ${index + 1} bonus cannot be negative`);
    });
  }));
  return out;
};

const tableProblems = (label: string, table: Dict | undefined, keys: readonly string[], integer = false): string[] =>
  keys.filter((key) => !isNumber(table?.[key], 0) || (integer && !Number.isInteger(table?.[key]))).map((key) => `${label} · ${levelLabel(key)}: enter ${integer ? 'a whole number' : 'a number'} of 0 or more`);

export const tokenCostProblems = (costs: Dict): string[] => [
  ...tableProblems('Player stats request', costs?.player_stats, LEVELS),
  ...tableProblems('Club stats request', costs?.club_stats, LEVELS),
  ...tableProblems('Match request (send)', costs?.match_request?.send, LEVELS, true),
  ...tableProblems('Match request (accept)', costs?.match_request?.accept, LEVELS, true),
  ...tableProblems('Flat cost', costs?.flat, ['club_match', 'heatmap_addon']),
  ...Object.entries((costs?.role_costs ?? {}) as Dict<Dict>).flatMap(([role, table]) => tableProblems(`${human(role)} action`, table, Object.keys(table ?? {}))),
];

export const registrationProblems = (costs: Dict): string[] => ['player', 'club'].flatMap((role) => tableProblems(`${human(role)} registration`, costs?.[role], LEVELS));

export const bioUpdateProblems = (costs: Dict): string[] => ['player', 'club'].flatMap((role) => tableProblems(`${human(role)} bio update`, costs?.[role], LEVELS));

export const rateProblems = (label: string, rates: Dict): string[] => TIERS.flatMap((tier) => tableProblems(`${label} ${human(tier)}`, rates?.[tier], [...LEVELS, 'club']));

export const multiplierProblems = (multipliers: Dict): string[] =>
  Object.entries(multipliers ?? {}).filter(([, value]) => !isNumber(value, 0.01) || (value as number) > 100).map(([code]) => `${code}: multiplier must be between 0.01 and 100`);

/** Problems for one settings field; an empty list means it can be saved. */
export const problemsFor = (field: string, value: any): string[] => {
  switch (field) {
    case 'subscription_pricing': return subscriptionProblems(value);
    case 'token_packages': return packageProblems(value);
    case 'token_costs': return tokenCostProblems(value);
    case 'registration_costs': return registrationProblems(value);
    case 'bio_update_costs': return bioUpdateProblems(value);
    case 'dco_rates': return rateProblems('DCO', value);
    case 'supervisor_rates': return rateProblems('Supervisor', value);
    case 'country_multipliers': return multiplierProblems(value);
    case 'platform_fee_percent': return isNumber(value, 0) && value <= 100 ? [] : ['Platform fee must be between 0 and 100 percent'];
    case 'opay': {
      const out: string[] = [];
      if (/\s/.test(String(value?.merchant_id || ''))) out.push('OPay merchant ID cannot contain spaces');
      if (value?.enabled && (!value.merchant_id || !value.public_key || (!value.secret_key && !value.secret_key_configured))) out.push('To enable OPay, enter the merchant ID, public key and secret key');
      return out;
    }
    case 'flutterwave': return /\s/.test(String(value?.public_key || '')) ? ['Flutterwave public key cannot contain spaces'] : [];
    default: return [];
  }
};
