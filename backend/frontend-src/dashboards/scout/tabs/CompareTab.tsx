/** Compare — up to four players side by side: profile facts and approved season statistics. */
import { useEffect, useState } from 'preact/hooks';
import { isAbortError, searchApi } from '../api';
import EmptyState from '../components/EmptyState';
import ReportModal from '../components/ReportModal';
import { Avatar, SectionHead } from '../components/ui';
import { titleCase } from '../lib/format';
import { LOWER_IS_BETTER, ageCell, placeOf, statLabel, statValue, toSummary } from '../lib/normalize';
import { useDash } from '../state/useDash';
import { COMPARE_LIMIT, useScout } from '../state/useScout';
import type { ScoutPlayer, StatsSummary } from '../types';

type Loaded = StatsSummary | 'loading' | 'error';

export default function CompareTab({ active }: { active: boolean }) {
  const { goTab } = useDash();
  const { compare, toggleCompare, clearCompare, watchlist, inCompare } = useScout();
  const [stats, setStats] = useState<Record<string, Loaded>>({});
  const [report, setReport] = useState(false);
  const ids = compare.map((player) => player.id).join(',');

  useEffect(() => {
    if (!active || !compare.length) return undefined;
    const controller = new AbortController();
    compare.filter((player) => !stats[player.id] || stats[player.id] === 'error').forEach((player) => {
      setStats((current) => ({ ...current, [player.id]: 'loading' }));
      searchApi.playerStats(player.id, controller.signal)
        .then((data) => setStats((current) => ({ ...current, [player.id]: toSummary(data) })))
        .catch((error) => { if (!isAbortError(error)) setStats((current) => ({ ...current, [player.id]: 'error' })); });
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, active]);

  if (!compare.length) {
    const suggestions = (watchlist ?? []).slice(0, 6);
    return (
      <div class="card">
        <EmptyState icon="fa-scale-balanced" title="No players selected for comparison" hint={`Choose Compare on up to ${COMPARE_LIMIT} players in Find Players or on your watchlist.`}>
          <div class="btn-row" style="justify-content:center;margin-top:.75rem;">
            <button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('players')}>Find players</button>
            <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('watchlist')}>Open watchlist</button>
          </div>
        </EmptyState>
        {suggestions.length ? (
          <>
            <h3 class="sc-sub">From your watchlist</h3>
            <div class="sc-chipset">{suggestions.map((entry) => <button key={entry.player.id} type="button" aria-pressed={inCompare(entry.player.id)} onClick={() => toggleCompare(entry.player)}>{entry.player.name}</button>)}</div>
          </>
        ) : null}
      </div>
    );
  }

  const summaries = compare.map((player) => stats[player.id]);
  const keys = Array.from(new Set(summaries.flatMap((item) => (item && typeof item === 'object' ? Object.keys(item.stats) : []))));
  const best = (values: (number | null)[], lower: boolean): number | null => {
    const numbers = values.filter((value): value is number => value !== null);
    if (numbers.length < 2 || new Set(numbers).size < 2) return null;
    return lower ? Math.min(...numbers) : Math.max(...numbers);
  };
  const profile: [string, (player: ScoutPlayer) => string][] = [
    ['Position', (p) => p.position], ['Club', (p) => p.club || 'No club'], ['Level', (p) => titleCase(p.level)], ['Age', (p) => ageCell(p)],
    ['Nationality', (p) => p.nationality], ['Location', (p) => placeOf(p)], ['Foot', (p) => titleCase(p.foot)],
    ['Height', (p) => (p.height ? `${p.height} cm` : '')], ['Weight', (p) => (p.weight ? `${p.weight} kg` : '')],
  ];
  const numberRow = (label: string, values: (number | null)[], lower = false, format: (value: number) => string = statValue) => {
    const top = best(values, lower);
    return (
      <tr key={label}>
        <td>{label}</td>
        {values.map((value, index) => <td key={compare[index].id} class={value !== null && value === top ? 'sc-best' : undefined}>{value === null ? '—' : format(value)}</td>)}
      </tr>
    );
  };
  const valueOf = (item: Loaded | undefined, read: (summary: StatsSummary) => number | undefined): number | null => {
    if (!item || typeof item !== 'object') return null;
    const value = read(item);
    return typeof value === 'number' ? value : null;
  };

  return (
    <>
      <div class="card">
        <SectionHead title="Player comparison" icon="fa-scale-balanced" note="The best value in each row is highlighted. Statistics come from approved match records.">
          <button type="button" class="btn btn-ghost btn-sm no-print" onClick={clearCompare}>Clear</button>
          <button type="button" class="btn btn-outline btn-sm no-print" onClick={() => window.print()}><i class="fas fa-print" aria-hidden="true"></i> Print</button>
          <button type="button" class="btn btn-primary btn-sm no-print" disabled={compare.length < 2} onClick={() => setReport(true)}><i class="fas fa-file-pen" aria-hidden="true"></i> Save as report</button>
        </SectionHead>
        {compare.length < 2 ? <p class="info-note" style="margin-bottom:.75rem;">Add at least one more player to compare.</p> : null}
        <div class="sc-compare-wrap" tabIndex={0} role="region" aria-label="Comparison table">
          <table class="sc-compare">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Attribute</span></th>
                {compare.map((player) => (
                  <th key={player.id} scope="col">
                    <span class="sc-compare__who">
                      <Avatar name={player.name} photo={player.photo} size={54} />
                      {player.name}
                      <small class="sc-mono">{player.id}</small>
                      <button type="button" class="sc-link no-print" onClick={() => toggleCompare(player)}>Remove</button>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr class="sc-compare__section"><td colSpan={compare.length + 1}>Profile</td></tr>
              {profile.map(([label, read]) => <tr key={label}><td>{label}</td>{compare.map((player) => <td key={player.id}>{read(player) || '—'}</td>)}</tr>)}
              <tr class="sc-compare__section"><td colSpan={compare.length + 1}>Season statistics</td></tr>
              <tr>
                <td>Status</td>
                {compare.map((player) => {
                  const item = stats[player.id];
                  return <td key={player.id}>{item === 'error' ? <span class="sc-reason">Could not load</span> : !item || item === 'loading' ? 'Loading…' : item.matches ? 'Approved data' : 'No tracked matches'}</td>;
                })}
              </tr>
              {numberRow('Matches', summaries.map((item) => valueOf(item, (summary) => summary.matches)))}
              {numberRow('Performance score', summaries.map((item) => valueOf(item, (summary) => (summary.matches && summary.score ? summary.score : undefined))), false, (value) => value.toFixed(1))}
              {keys.map((key) => numberRow(statLabel(key), summaries.map((item) => valueOf(item, (summary) => summary.stats[key])), LOWER_IS_BETTER.test(key)))}
            </tbody>
          </table>
        </div>
      </div>
      {report ? <ReportModal preset={{ type: 'player_comparison', players: compare }} onClose={() => setReport(false)} /> : null}
    </>
  );
}
