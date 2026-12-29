/** One match: lineups, who is covered, which officers can take it, and assigning them. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { operationsApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import EnejiLoader from '../../components/EnejiLoader';
import { Avatar, PresenceLabel, SectionHead, Stale, StatusChip, Tag } from '../../components/Shared';
import { errorText, fixtureName, formatDate, formatTime, place, plural, titleCase } from '../../lib/format';
import { useLoad } from '../../state/useLoad';
import { useSupervisor } from '../../state/useSupervisor';
import GiveStats from './GiveStats';
import type { MatchOfficer, MatchPlayer, WorkRow, WorkStatus, MatchDetail as Detail } from '../../types';

/** The request and assignment records use their own words; show the same labels as everywhere else. */
const asStatus = (raw: string): WorkStatus => {
  const value = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'pending') return 'awaiting_officer';
  if (value === 'submitted') return 'pending_approval';
  if (value === 'approved' || value === 'verified') return 'completed';
  if (value === 'rejected') return 'returned';
  if (value === 'tracking') return 'in_progress';
  return value as WorkStatus;
};

function AssignPanel({ detail, onDone }: { detail: Detail; onDone: () => void }) {
  const { uid, toast } = useSupervisor();
  const { match, officers, players, team_request: team, limits, closed } = detail;
  const [officerId, setOfficerId] = useState('');
  const [mode, setMode] = useState<'team' | 'players'>(team.available ? 'team' : 'players');
  const [picked, setPicked] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState('');
  // Finding the right officer quickly on matchday: by name or place, close to the venue, and free to take work.
  const [query, setQuery] = useState('');
  const [nearVenue, setNearVenue] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const sameArea = (o: MatchOfficer) => {
    const norm = (value?: string) => (value || '').trim().toLowerCase();
    const state = norm(match.venue_state), lga = norm(match.venue_lga);
    return (!!state && norm(o.state) === state) || (!!lga && norm(o.lga) === lga);
  };
  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return officers
      .filter((o) => !freeOnly || (o.eligible && !o.team && o.players < limits.players_per_officer))
      .filter((o) => !nearVenue || sameArea(o))
      .filter((o) => { const hay = [o.name, o.city, o.lga, o.state, o.country, o.tier ? `tier ${o.tier}` : ''].join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); })
      // Officers already on this match first, then those who can take it, then those nearest the ground.
      .map((o, index) => ({ o, index, rank: (o.recruited || o.team || o.players ? 0 : 4) + (o.eligible ? 0 : 2) + (sameArea(o) ? 0 : 1) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ o }) => o);
  }, [officers, query, nearVenue, freeOnly, match.venue_state, match.venue_lga, limits.players_per_officer]);
  const onList = officers.filter((o) => o.recruited && !o.standby).length;
  const onStandby = officers.filter((o) => o.recruited && o.standby).length;
  const working = officers.filter((o) => o.team || o.players > 0).length;
  const officer = officers.find((o) => o.id === officerId) ?? null;
  const free = players.filter((p) => p.assignable);
  const room = officer ? Math.max(0, limits.players_per_officer - officer.players) : limits.players_per_officer;

  // Someone else may take a player or an officer while this form is open; drop what is no longer possible.
  useEffect(() => {
    setPicked((current) => {
      const next = current.filter((id) => free.some((p) => p.player_id === id)).slice(0, room);
      return next.length === current.length ? current : next;
    });
    if (mode === 'team' && !team.available) setMode('players');
  }, [detail, officerId]);

  const run = async (label: string, job: () => Promise<unknown>, done: string) => {
    setBusy(label);
    try {
      await job();
      toast(done, 'success');
      setPicked([]);
      setNotes('');
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setBusy('');
      onDone();
    }
  };

  const toggle = (id: string) => setPicked((current) => current.includes(id) ? current.filter((x) => x !== id) : current.length < room ? [...current, id] : current);
  const teamBlocked = officer && (officer.team || officer.players > 0) ? 'This officer already has work on this match.' : '';
  const canAssign = !!officer && officer.eligible && !closed && !busy && (mode === 'team' ? team.available && !teamBlocked : picked.length > 0 && !officer.team);

  return (
    <>
      <div class="card">
        <SectionHead icon="fa-user-shield" title="Officers" note="Your team first, then officers without a supervisor" />
        {closed ? <p class="info-note">{closed}</p> : null}
        {officers.length ? (
          <>
            <dl class="sv-facts sv-facts--tight">
              <div><dt>On the match list</dt><dd>{onList} of {limits.officers_per_match}</dd></div>
              <div><dt>Standby</dt><dd>{onStandby}</dd></div>
              <div><dt>With work on this match</dt><dd>{working}</dd></div>
              <div><dt>Players still waiting</dt><dd>{free.length}</dd></div>
            </dl>
            <div class="sv-finder" role="search">
              <label class="sr-only" for={`officer-search-${match.match_id}`}>Find an officer</label>
              <input id={`officer-search-${match.match_id}`} type="search" value={query} placeholder="Find an officer by name, town or state" onInput={(event) => setQuery(event.currentTarget.value)} />
              <label class="sv-finder__toggle"><input type="checkbox" checked={nearVenue} disabled={!match.venue_state && !match.venue_lga} onChange={(event) => setNearVenue(event.currentTarget.checked)} /> Near the venue{match.venue_state ? ` (${match.venue_state})` : ''}</label>
              <label class="sv-finder__toggle"><input type="checkbox" checked={freeOnly} onChange={(event) => setFreeOnly(event.currentTarget.checked)} /> Free to take work</label>
              <span class="sv-muted">{shown.length} of {officers.length}</span>
            </div>
          </>
        ) : null}
        {officers.length === 0 ? <EmptyState compact icon="fa-user-slash" title="No officers available" hint="Add officers in My Officers." />
          : shown.length === 0 ? <EmptyState compact icon="fa-magnifying-glass" title="No officer matches" hint="Clear the search or the filters to see everyone." /> : (
          <ul class="sv-officers">
            {shown.map((item: MatchOfficer) => (
              <li key={item.id} class={`sv-officer ${officerId === item.id ? 'sv-officer--on' : ''} ${item.eligible ? '' : 'sv-officer--off'}`}>
                <label class="sv-officer__pick">
                  <input type="radio" name={`officer-${match.match_id}`} checked={officerId === item.id} disabled={!item.eligible || !!closed} onChange={() => setOfficerId(item.id)} />
                  <Avatar name={item.name} photo={item.photo} presence={item.presence} size={38} />
                  <span class="sv-officer__main">
                    <strong>{item.name}</strong>
                    <PresenceLabel presence={item.presence} />
                    {place(item.city, item.lga, item.state) ? <span class="sv-muted"><i class="fas fa-location-dot" aria-hidden="true"></i> {place(item.city, item.lga, item.state)}</span> : null}
                    <span class="sv-chips">
                      <Tag tone={item.in_team ? 'blue' : 'grey'}>{item.in_team ? 'Your team' : 'No supervisor yet'}</Tag>
                      {sameArea(item) ? <Tag tone="green">Near the venue</Tag> : null}
                      {item.tier ? <Tag>Tier {item.tier}</Tag> : null}
                      {item.team ? <Tag tone="green">Whole match</Tag> : null}
                      {item.players ? <Tag tone="green">{plural(item.players, 'player')}</Tag> : null}
                      {item.recruited ? <Tag tone={item.standby ? 'amber' : 'violet'}>{item.standby ? 'Standby' : 'On match list'}</Tag> : null}
                    </span>
                    {item.reason ? <span class="sv-reason">{item.reason}</span> : null}
                  </span>
                </label>
                <span class="sv-officer__actions">
                  {!item.recruited && item.eligible && !closed ? (
                    <>
                      <button type="button" class="btn btn-outline btn-sm" disabled={!!busy} onClick={() => run(item.id, () => operationsApi.recruit(uid, match.match_id, item.id, false), `${item.name} added to the match list`)}>Add to list</button>
                      <button type="button" class="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run(item.id, () => operationsApi.recruit(uid, match.match_id, item.id, true), `${item.name} put on standby`)}>Standby</button>
                    </>
                  ) : null}
                  {item.recruited && item.standby && !closed ? <button type="button" class="btn btn-outline btn-sm" disabled={!!busy} onClick={() => run(item.id, () => operationsApi.recruit(uid, match.match_id, item.id, false), `${item.name} called up`)}>Call up</button> : null}
                  {item.recruited && !item.team && !item.players ? <button type="button" class="btn btn-warn-outline btn-sm" disabled={!!busy} onClick={() => run(item.id, () => operationsApi.release(uid, match.match_id, item.id), `${item.name} released`)}>Release</button> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!closed ? (
        <div class="card">
          <SectionHead icon="fa-paper-plane" title="Send assignment" note={officer ? `To ${officer.name}` : 'Choose an officer above first'} />
          <div class="sv-choice" role="radiogroup" aria-label="What to assign">
            <button type="button" role="radio" aria-checked={mode === 'team'} class={mode === 'team' ? 'on' : ''} disabled={!team.available} onClick={() => setMode('team')}>
              <strong>Whole match</strong>
              <span>{team.covered_by ? `Covered by ${team.covered_by}` : !team.available ? 'This match has no tracking agreement' : team.waiting ? 'Club request waiting' : 'Team statistics for both sides'}</span>
            </button>
            <button type="button" role="radio" aria-checked={mode === 'players'} class={mode === 'players' ? 'on' : ''} onClick={() => setMode('players')}>
              <strong>Individual players</strong>
              <span>Paid requests only · up to {limits.players_per_officer} per officer</span>
            </button>
          </div>

          {mode === 'players' ? (
            free.length === 0 ? <p class="sv-muted">No player on this match has a paid stats request waiting for an officer.</p> : (
              <>
                <p class="sv-muted">{picked.length} of {room} selected{officer && officer.players ? ` (this officer already has ${officer.players})` : ''}</p>
                <div class="sv-pick-list">
                  {free.map((p: MatchPlayer) => (
                    <label key={p.player_id} class={`sv-pick ${picked.includes(p.player_id) ? 'on' : ''}`}>
                      <input type="checkbox" checked={picked.includes(p.player_id)} disabled={!picked.includes(p.player_id) && picked.length >= room} onChange={() => toggle(p.player_id)} />
                      <span class="sv-shirt">{p.jersey_number || '–'}</span>
                      <span class="sv-pick__main"><strong>{p.name}</strong><span>{[p.position, p.club].filter(Boolean).join(' · ')}</span></span>
                      <Tag tone="blue">Paid request</Tag>
                    </label>
                  ))}
                </div>
              </>
            )
          ) : teamBlocked ? <p class="sv-reason">{teamBlocked}</p> : null}

          <div class="form-group">
            <label for="sv-notes">Instructions for the officer (optional)</label>
            <textarea id="sv-notes" class="sv-textarea" rows={2} maxLength={500} value={notes} onInput={(e) => setNotes((e.target as HTMLTextAreaElement).value)} />
          </div>
          <button type="button" class="btn btn-primary" disabled={!canAssign}
            onClick={() => officer && run('assign', () => operationsApi.assign(uid, match.match_id, { dco_id: officer.id, player_ids: mode === 'players' ? picked : [], team: mode === 'team', notes: notes.trim() }), `Assignment sent to ${officer.name}`)}>
            <i class="fas fa-paper-plane" aria-hidden="true"></i> {busy === 'assign' ? 'Sending…' : 'Send assignment'}
          </button>
        </div>
      ) : null}
    </>
  );
}

export default function MatchDetail({ matchId, active, onBack }: { matchId: string; active: boolean; onBack: () => void }) {
  const { uid, versions, refresh, toast } = useSupervisor();
  const detail = useLoad((signal) => operationsApi.match(uid, matchId, signal),
    [uid, matchId, versions.assignments, versions.matches, versions.team], active);
  const [withdrawing, setWithdrawing] = useState<WorkRow | null>(null);
  const [busy, setBusy] = useState(false);
  const data = detail.data && detail.data.match.match_id === matchId ? detail.data : null;
  const reload = () => { detail.reload(); refresh(['monitoring']); };

  const back = <button type="button" class="btn btn-outline btn-sm" onClick={onBack}><i class="fas fa-arrow-left" aria-hidden="true"></i> All matches</button>;
  if (!data) {
    if (detail.error) return <div class="card">{back}<EmptyState tone="error" title="This match could not be opened" hint={detail.error} onRetry={detail.reload} /></div>;
    return <EnejiLoader label="Loading match…" />;
  }
  const { match, lineups, players, assignments } = data;

  const withdraw = async () => {
    if (!withdrawing) return;
    setBusy(true);
    try {
      await operationsApi.withdraw(uid, withdrawing.assignment_id);
      toast('Assignment withdrawn', 'success');
    } catch (error) {
      toast(errorText(error), 'error', 7000);
    } finally {
      setBusy(false);
      setWithdrawing(null);
      reload();
    }
  };

  return (
    <>
      {detail.error ? <Stale error={detail.error} onRetry={detail.reload} /> : null}
      <div class="card sv-matchhead">
        {back}
        <h2>{fixtureName(match)}</h2>
        <p>{formatDate(match.match_date)} · {formatTime(match.match_time) || 'Time not set'}</p>
        <p class="sv-muted">{place(match.venue, match.venue_lga, match.venue_state, match.venue_country) || 'Venue not set'}{match.competition ? ` · ${match.competition}` : ''}</p>
        <div class="sv-chips">
          <Tag tone={match.status.toLowerCase().startsWith('cancel') ? 'red' : 'blue'}>{titleCase(match.status)}</Tag>
          {match.tracking ? <Tag>Tracking: {titleCase(match.tracking)}</Tag> : null}
          {(['home', 'away'] as const).map((side) => {
            const lineup = lineups[side];
            return lineup
              ? <Tag key={side} tone="green" icon="fa-list-ol">{lineup.club_name}: {lineup.starters} starters, {lineup.substitutes} subs{lineup.formation ? `, ${lineup.formation}` : ''}</Tag>
              : <Tag key={side} tone="amber" icon="fa-list-ol">{side === 'home' ? 'Home' : 'Away'} lineup not submitted</Tag>;
          })}
        </div>
      </div>

      <div class="card">
        <SectionHead icon="fa-clipboard-list" title="Assignments on this match" note={plural(assignments.length, 'item')} />
        {assignments.length === 0 ? <EmptyState compact icon="fa-clipboard" title="Nothing assigned yet" /> : assignments.map((row) => (
          <div class="sv-row" key={row.key}>
            <div class="sv-row__main">
              <strong>{row.kind === 'player' ? row.player_name || 'Player' : row.club_name ? `${row.club_name} (team statistics)` : 'Whole match'}</strong>
              <span class="sv-muted">{row.dco_name || 'No officer yet'}{row.decline_reason ? ` · ${row.decline_reason}` : ''}</span>
            </div>
            <StatusChip status={row.status} />
            {row.can_withdraw ? <button type="button" class="btn btn-warn-outline btn-sm" onClick={() => setWithdrawing(row)}>Withdraw</button> : null}
          </div>
        ))}
      </div>

      <div class="sv-columns">
        <div class="sv-stack"><AssignPanel key={matchId} detail={data} onDone={reload} /><GiveStats key={`give-${matchId}`} detail={data} onDone={reload} /></div>
        <div class="card">
          <SectionHead icon="fa-people-group" title="Players" note={plural(players.length, 'player')} />
          {players.length === 0 ? <EmptyState compact icon="fa-users-slash" title="No players listed yet" hint="Players appear when a club submits its lineup or a statistics request arrives." /> : (
            <div class="table-scroll">
              <table class="sv-table">
                <caption class="sr-only">Players of this match and their officers</caption>
                <thead><tr><th scope="col">#</th><th scope="col">Player</th><th scope="col">Lineup</th><th scope="col">Request</th><th scope="col">Officer</th></tr></thead>
                <tbody>
                  {players.map((p) => (
                    <tr key={p.player_id}>
                      <td><span class="sv-shirt">{p.jersey_number || '–'}</span></td>
                      <td><strong>{p.name}</strong><div class="sv-muted">{[p.position, p.club, p.level ? titleCase(p.level) : ''].filter(Boolean).join(' · ')}</div></td>
                      <td>{p.lineup ? titleCase(p.lineup) : '—'}</td>
                      <td>{p.requested ? <StatusChip status={asStatus(p.request_status)} /> : <span class="sv-muted">No request</span>}</td>
                      <td>{p.dco_name || (p.blocked ? <span class="sv-reason">{p.blocked}</span> : <span class="sv-muted">None</span>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {withdrawing ? (
        <ConfirmDialog title="Withdraw assignment" danger busy={busy} icon="fa-rotate-left" confirmLabel="Withdraw"
          message={`${withdrawing.dco_name} will be told that ${withdrawing.kind === 'player' ? withdrawing.player_name : 'the match'} is no longer theirs.`}
          onCancel={() => setWithdrawing(null)} onConfirm={() => { void withdraw(); }} />
      ) : null}
    </>
  );
}
