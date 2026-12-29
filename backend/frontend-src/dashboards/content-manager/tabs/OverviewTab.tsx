/** OverviewTab — the manager's day at a glance: portfolio, open requests, linked matches and what needs attention. */
import { useMemo } from 'preact/hooks';
import Avatar from '../components/Avatar';
import EmptyState from '../components/EmptyState';
import { daysUntil, fmtDate, isClosedWell, isOpenRequest, lc, plural, statusTone, titleCase, tokens } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import type { Dict } from '../types';
import { useNow } from './matchcentre/hooks';
import { groupLinkedMatches, koOf, asFixture, linkedMatchAvailable } from './matchcentre/logic';

interface Attention { icon: string; tone: 'amber' | 'red' | 'blue'; text: string; action: string; run: () => void; }

export default function OverviewTab() {
  const { data, failed, goTab, requestStats, openReport, openLinkedMatches, reload } = useDashboard();
  const now: number = useNow(60000);
  const { players, requests, contracts, manager } = data;

  const groups = useMemo(() => groupLinkedMatches(data.linkedMatches, requests, now) as Dict[], [data.linkedMatches, requests, now]);
  const waiting = groups.filter(linkedMatchAvailable);
  const uncovered = new Set(waiting.flatMap((g) => g.open.map((p: Dict) => p.player_id))).size;
  const open = requests.filter(isOpenRequest);
  const completed = requests.filter(isClosedWell);
  const pendingAgreements = contracts.filter((c) => lc(c.status) === 'pending');
  const tokenTotal = players.reduce((n, p) => n + (Number(p.token_available) || 0), 0);

  const upcoming = useMemo(() => open
    .map((r) => ({ r, ko: koOf(asFixture(r)) as number }))
    .filter((x) => !Number.isFinite(x.ko) || x.ko > now - 3 * 3600000)
    .sort((a, b) => (Number.isFinite(a.ko) ? a.ko : Infinity) - (Number.isFinite(b.ko) ? b.ko : Infinity))
    .slice(0, 5), [open, now]);

  const attention = useMemo<Attention[]>(() => {
    const items: Attention[] = [];
    if (waiting.length) items.push({ icon: 'fa-link', tone: 'blue', text: `${plural(waiting.length, 'linked match')} waiting for a stats request (${plural(uncovered, 'player')} not covered).`, action: 'View matches', run: openLinkedMatches });
    const empty = players.filter((p) => (Number(p.token_available) || 0) <= 0);
    if (empty.length) items.push({ icon: 'fa-coins', tone: 'amber', text: `${empty.slice(0, 3).map((p) => p.name).join(', ')}${empty.length > 3 ? ` and ${empty.length - 3} more` : ''} ${empty.length === 1 ? 'has' : 'have'} no tokens available. Only the player can top up their wallet.`, action: 'Open My Players', run: () => goTab('portfolio') });
    const ending = players.filter((p) => { const d = daysUntil(p.contract_end_date); return d !== null && d >= 0 && d <= 30; });
    if (ending.length) items.push({ icon: 'fa-hourglass-half', tone: 'amber', text: `${plural(ending.length, 'agreement')} end${ending.length === 1 ? 's' : ''} within 30 days.`, action: 'Open Agreements', run: () => goTab('agreements') });
    if (pendingAgreements.length) items.push({ icon: 'fa-file-signature', tone: 'blue', text: `${plural(pendingAgreements.length, 'agreement')} waiting for a player's answer.`, action: 'Open Agreements', run: () => goTab('agreements') });
    if (failed.length) items.push({ icon: 'fa-triangle-exclamation', tone: 'red', text: 'Some sections could not be loaded, so figures on this page may be incomplete.', action: 'Reload', run: () => { void reload(); } });
    return items;
  }, [waiting.length, uncovered, players, pendingAgreements.length, failed.length]);

  const metrics: [string, string, string | number, string, () => void][] = [
    ['fa-users', 'Managed players', players.length, 'In your portfolio', () => goTab('portfolio')],
    ['fa-satellite-dish', 'Open requests', open.length, 'Pending, assigned or in progress', () => goTab('matchcentre', 'history')],
    ['fa-circle-check', 'Completed requests', completed.length, 'Tracked and delivered', () => goTab('matchcentre', 'history')],
    ['fa-link', 'Linked matches', waiting.length, 'Waiting for a stats request', openLinkedMatches],
    ['fa-file-signature', 'Pending agreements', pendingAgreements.length, "Awaiting a player's answer", () => goTab('agreements')],
    ['fa-coins', 'Player tokens', tokenTotal, 'Available across player wallets', () => goTab('portfolio')],
  ];
  const firstName = String(manager?.name || '').split(/\s+/)[0];

  return (
    <div>
      <div class="card cm-banner">
        <div>
          <div class="cm-banner__title">{firstName ? `Welcome back, ${firstName}` : 'Welcome back'}</div>
          <div class="cm-banner__text">Request match statistics for the players you manage and their clubs, follow every request and publish verified performance cards.</div>
        </div>
        <div class="cm-banner__actions">
          <button type="button" class="btn cm-banner__btn" onClick={() => goTab('matchcentre', 'player')}><i class="fas fa-user-plus" aria-hidden="true"></i> Player stats request</button>
          <button type="button" class="btn cm-banner__btn cm-banner__btn--ghost" onClick={() => goTab('matchcentre', 'club')}><i class="fas fa-shield-halved" aria-hidden="true"></i> Club stats request</button>
        </div>
      </div>

      <div class="cm-metrics">
        {metrics.map(([icon, label, value, hint, run]) => (
          <button key={label} type="button" class="cm-metric cm-metric--action" onClick={run}>
            <span class="cm-metric__icon" aria-hidden="true"><i class={`fas ${icon}`}></i></span>
            <span class="cm-metric__value">{typeof value === 'number' ? value.toLocaleString() : value}</span>
            <span class="cm-metric__label">{label}</span>
            <span class="cm-metric__hint">{hint}</span>
          </button>
        ))}
      </div>

      <div class="mc-duo">
        <section class="card" aria-labelledby="cm-ov-attention">
          <div class="card-title"><span id="cm-ov-attention"><i class="fas fa-bell"></i> Needs your attention</span>{attention.length ? <span class="count-pill">{attention.length}</span> : null}</div>
          {attention.length ? attention.map((item) => (
            <div key={item.text} class={`cm-attention cm-attention--${item.tone}`}>
              <i class={`fas ${item.icon}`} aria-hidden="true"></i>
              <span>{item.text}</span>
              <button type="button" class="btn btn-outline btn-sm" onClick={item.run}>{item.action}</button>
            </div>
          )) : <EmptyState compact icon="fa-circle-check" title="You're all caught up" hint="Linked matches, low wallets and agreements that need an answer show up here." />}
        </section>

        <section class="card" aria-labelledby="cm-ov-upcoming">
          <div class="card-title"><span id="cm-ov-upcoming"><i class="fas fa-calendar-days"></i> Next tracked matches</span>
            <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('matchcentre', 'history')}>All requests</button></div>
          {upcoming.length ? upcoming.map(({ r }) => (
            <div key={r.reference_id || r.request_id} class="cm-row">
              <div class="cm-row__main">
                <strong>{r.home_team || 'TBD'} vs {r.away_team || 'TBD'}</strong>
                <small>{fmtDate(r.match_date)}{r.match_time ? ` · ${r.match_time}` : ''} · {r.request_kind === 'club' ? `${r.club_name || 'Club'} (club)` : (r.player_name || 'Player')}</small>
              </div>
              <span class={`badge badge-${statusTone(r.status)}`}>{titleCase(r.status || 'Pending')}</span>
            </div>
          )) : <EmptyState compact icon="fa-calendar-xmark" title="No open stats requests" hint="Requests you or your players submit appear here until the match is tracked.">
              {players.length ? <button type="button" class="btn btn-primary btn-sm" style="margin-top:.5rem;" onClick={() => goTab('matchcentre', 'player')}><i class="fas fa-plus" aria-hidden="true"></i> New stats request</button> : null}
            </EmptyState>}
        </section>
      </div>

      <section class="card" aria-labelledby="cm-ov-portfolio">
        <div class="card-title"><span id="cm-ov-portfolio"><i class="fas fa-user-group"></i> Portfolio snapshot</span>
          <button type="button" class="btn btn-outline btn-sm" onClick={() => goTab('portfolio')}>All players</button></div>
        {failed.includes('players') && !players.length
          ? <EmptyState tone="error" icon="fa-cloud-bolt" title="Your players could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['players']); }} />
          : players.length ? (
            <div class="cm-snapshot">
              {players.slice(0, 6).map((p) => (
                <div key={p.player_id} class="cm-snapshot__item">
                  <Avatar name={p.name} src={p.photo_url} size={44} />
                  <div class="cm-snapshot__text">
                    <strong>{p.name}</strong>
                    <small>{[p.club_name || 'No registered club', p.position].filter(Boolean).join(' · ')}</small>
                    <small><i class="fas fa-coins" aria-hidden="true"></i> {tokens(p.token_available)} available</small>
                  </div>
                  <div class="cm-snapshot__actions">
                    <button type="button" class="btn btn-primary btn-sm" onClick={() => requestStats([p.player_id])}><i class="fas fa-chart-line" aria-hidden="true"></i> Request stats</button>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => openReport(p)}>Report</button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="fa-users-slash" title="No managed players yet" hint="A player joins your portfolio when they accept your content management agreement.">
              <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('discover')}><i class="fas fa-compass" aria-hidden="true"></i> Find players</button>
            </EmptyState>
          )}
      </section>
    </div>
  );
}
