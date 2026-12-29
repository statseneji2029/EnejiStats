/**
 * SquadTab — every registered, affiliated and listed player of the club, with
 * the profile each player keeps on the Player Dashboard and season totals from
 * approved match statistics. Searchable, filterable, sortable; prints as a
 * branded squad sheet and exports to CSV.
 */
import { useMemo, useState } from 'preact/hooks';
import EmptyState from '../components/EmptyState';
import EnejiLoader from '../components/EnejiLoader';
import { PrintFooter, PrintHeader } from '../components/PrintFrame';
import { clubName, clubUid } from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import type { SquadPlayer } from '../types';
import PlayerCard from './squad/PlayerCard';
import PlayerDetail from './squad/PlayerDetail';
import {
  GROUPS, SORTS, downloadText, groupOf, isActive, isUnavailable, levelOf, playerKey, playerName, ratingOf, sortPlayers, squadCsv,
  squadSummary, stat, statusLabel, type SortKey,
} from './squad/logic';
import './squad/squad.css';

type StatusFilter = 'all' | 'available' | 'unavailable' | 'verified';

export default function SquadTab() {
  const { data, uid, failed, pending, reload, toast, openMatchCentre } = useDashboard();
  const { squad, club } = data;
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<'all' | string>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortKey>('number');
  const [refreshing, setRefreshing] = useState(false);

  const summary = useMemo(() => squadSummary(squad), [squad]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortPlayers(squad.filter((p) => {
      if (group !== 'all' && groupOf(p) !== group) return false;
      if (status === 'available' && (!isActive(p) || isUnavailable(p))) return false;
      if (status === 'unavailable' && isActive(p) && !isUnavailable(p)) return false;
      if (status === 'verified' && !p.is_verified) return false;
      return !q || [playerName(p), p.position, p.player_id, p.nationality, String(p.jersey_number ?? ''), ...(p.secondary_positions || [])].some((v) => String(v || '').toLowerCase().includes(q));
    }), sort);
  }, [squad, query, group, status, sort]);
  const selectedPlayer = selected ? squad.find((p, index) => playerKey(p, index) === selected) || null : null;
  const filtered = visible.length !== squad.length;
  const clubId = clubUid(club) || uid;

  const refresh = async () => {
    setRefreshing(true);
    const bad = await reload(['squad']);
    setRefreshing(false);
    toast(bad.length ? 'The squad could not be refreshed.' : 'Squad updated.', bad.length ? 'error' : 'success', 2500);
  };
  const exportCsv = () => {
    if (!visible.length) { toast('There are no players to export.', 'warning'); return; }
    const safe = clubName(club).trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'club';
    downloadText(`${safe}-squad-enejistats.csv`, squadCsv(visible));
    toast(`Squad list downloaded (${visible.length} player${visible.length === 1 ? '' : 's'}).`, 'success', 3000);
  };

  if (pending.includes('squad') && !squad.length) return <EnejiLoader label="Loading squad and season statistics…" />;
  if (failed.includes('squad') && !squad.length) {
    return <div class="card"><EmptyState tone="error" icon="fa-users-slash" title="The squad could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['squad']); }} /></div>;
  }

  return (
    <div class="sqx" data-print-area>
      <div class="action-btns no-print">
        <button type="button" class="action-btn btn-print" onClick={() => window.print()} disabled={!squad.length}><i class="fas fa-print" aria-hidden="true"></i> Print Squad</button>
        <button type="button" class="action-btn btn-copy-link" onClick={exportCsv} disabled={!squad.length}><i class="fas fa-download" aria-hidden="true"></i> Download CSV</button>
        <button type="button" class="action-btn btn-copy-link" onClick={() => { void refresh(); }} disabled={refreshing}><i class={`fas fa-rotate ${refreshing ? 'fa-spin' : ''}`} aria-hidden="true"></i> Refresh</button>
      </div>

      {selectedPlayer ? <PlayerDetail player={selectedPlayer} onClose={() => setSelected(null)} onRequestStats={() => { setSelected(null); openMatchCentre('stats-tracking'); }} /> : null}

      <div class="card squad-banner no-print">
        <div style="font-size:1rem;font-weight:900;margin-bottom:.25rem;"><i class="fas fa-users" aria-hidden="true"></i> Squad — {squad.length} Player{squad.length !== 1 ? 's' : ''}</div>
        <div style="font-size:.82rem;opacity:.9;">Club ID: {clubId}. All registered, affiliated and contracted players appear below with their live profile and season statistics.</div>
        {squad.length ? (
          <div class="sqx-summary">
            <div><b>{summary.averageAge}</b><small>Average age</small></div>
            <div><b>{summary.verified}</b><small>Verified</small></div>
            <div><b>{summary.nationalities}</b><small>Nationalit{summary.nationalities === 1 ? 'y' : 'ies'}</small></div>
            <div><b>{summary.tracked}</b><small>With tracked stats</small></div>
            <div><b>{summary.goals}</b><small>Goals tracked</small></div>
          </div>
        ) : null}
      </div>

      {squad.length === 0 ? (
        <div class="card empty-state no-print">
          <i class="fas fa-users" aria-hidden="true"></i>
          <div style="font-weight:700;margin-bottom:.4rem;color:#374151;">No squad members found</div>
          <div style="font-size:.8rem;">Players who register with your Club ID ({clubId}) or are affiliated with your club will automatically appear here.</div>
        </div>
      ) : (
        <>
          <div class="card sqx-toolbar no-print">
            <div class="sqx-search">
              <i class="fas fa-search" aria-hidden="true"></i>
              <input type="search" aria-label="Search squad" placeholder="Search name, position, shirt number or player ID…" value={query} onInput={(event) => setQuery(event.currentTarget.value)} />
            </div>
            <div class="filter-bar" role="group" aria-label="Filter by position group" style="margin-bottom:0;">
              <button type="button" class={`filter-btn${group === 'all' ? ' active' : ''}`} aria-pressed={group === 'all'} onClick={() => setGroup('all')}>All ({squad.length})</button>
              {GROUPS.filter((g) => summary.counts[g.id] > 0).map((g) => (
                <button type="button" key={g.id} class={`filter-btn${group === g.id ? ' active' : ''}`} aria-pressed={group === g.id} onClick={() => setGroup(g.id)}>{g.label} ({summary.counts[g.id]})</button>
              ))}
            </div>
            <div class="sqx-selects">
              <label>Show
                <select class="cd-select" value={status} onChange={(event) => setStatus(event.currentTarget.value as StatusFilter)}>
                  <option value="all">All players</option>
                  <option value="available">Available</option>
                  <option value="unavailable">Unavailable / inactive</option>
                  <option value="verified">Verified only</option>
                </select>
              </label>
              <label>Sort by
                <select class="cd-select" value={sort} onChange={(event) => setSort(event.currentTarget.value as SortKey)}>
                  {SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
            </div>
            {filtered ? <div class="sqx-count" aria-live="polite">Showing {visible.length} of {squad.length} players <button type="button" class="cd-link" onClick={() => { setQuery(''); setGroup('all'); setStatus('all'); }}>Clear filters</button></div> : null}
          </div>

          <div class="no-print">
            {visible.length === 0 ? <div class="card"><EmptyState icon="fa-filter" title="No players match these filters" /></div> : GROUPS.map((g) => {
              const players = visible.filter((p) => groupOf(p) === g.id);
              if (!players.length) return null;
              return (
                <div key={g.id} class="card">
                  <div class="sq-group-title">
                    <span class="sq-group-icon" style={`background:${g.color}18;`}><i class={`fas ${g.icon}`} style={`color:${g.color};`} aria-hidden="true"></i></span>
                    <span style="font-weight:800;font-size:.92rem;">{g.label}</span>
                    <span class="sq-group-count">{players.length}</span>
                  </div>
                  <div class="sqx-grid">
                    {players.map((p) => { const key = playerKey(p, squad.indexOf(p)); return <PlayerCard key={key} player={p} onOpen={() => setSelected(key)} />; })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Print-only squad sheet: the same players, filters and order as on screen. */}
          <div class="sqx-print" data-print-only>
            <PrintHeader title={`Squad List (${visible.length} player${visible.length === 1 ? '' : 's'})`} />
            <table class="sqx-print__table">
              <thead><tr><th>No.</th><th>Player</th><th>Position</th><th>Age</th><th>Nationality</th><th>Ht</th><th>Foot</th><th>Level</th><th>Status</th><th>Apps</th><th>Mins</th><th>G</th><th>A</th><th>Rating</th></tr></thead>
              <tbody>
                {GROUPS.map((g) => {
                  const players = visible.filter((p: SquadPlayer) => groupOf(p) === g.id);
                  if (!players.length) return null;
                  return [
                    <tr key={`${g.id}-head`} class="sqx-print__group"><td colSpan={14}>{g.label} ({players.length})</td></tr>,
                    ...players.map((p, index) => (
                      <tr key={playerKey(p, index)}>
                        <td>{p.jersey_number ?? ''}</td><td><strong>{playerName(p)}</strong><br /><span class="cd-mono">{p.player_id}</span></td><td>{p.position || '—'}</td>
                        <td>{p.age ?? '—'}</td><td>{p.nationality || '—'}</td><td>{p.height || '—'}</td><td>{p.preferred_foot || '—'}</td><td>{levelOf(p) || '—'}</td><td>{statusLabel(p)}</td>
                        <td>{stat(p, 'matches_played')}</td><td>{stat(p, 'minutes_played')}</td><td>{stat(p, 'goals')}</td><td>{stat(p, 'assists')}</td><td>{ratingOf(p)?.toFixed(1) ?? '—'}</td>
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
            <PrintFooter />
          </div>
        </>
      )}

      <div class="btn-row no-print" style="margin-top:.5rem;">
        <button type="button" class="btn btn-primary" onClick={() => openMatchCentre('stats-tracking')}><i class="fas fa-satellite-dish" aria-hidden="true"></i> Stats Tracking</button>
        <button type="button" class="btn btn-outline" onClick={() => openMatchCentre('match-requests')}><i class="fas fa-handshake" aria-hidden="true"></i> Match Requests</button>
        <button type="button" class="btn btn-outline" onClick={() => openMatchCentre('matchday-lineup')}><i class="fas fa-people-group" aria-hidden="true"></i> Matchday Lineup</button>
      </div>
    </div>
  );
}
