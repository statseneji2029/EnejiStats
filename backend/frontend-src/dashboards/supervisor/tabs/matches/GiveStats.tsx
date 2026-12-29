/** Give one player without a stats request to an officer. The player pays before seeing the statistics. */
import { useEffect, useState } from 'preact/hooks';
import { operationsApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import { SectionHead, Tag } from '../../components/Shared';
import { errorText, plural, titleCase } from '../../lib/format';
import { useSupervisor } from '../../state/useSupervisor';
import type { MatchDetail } from '../../types';

const USED_STATUS: Record<string, string> = {
  reserved: 'being tracked', submitted: 'waiting for your review', owed: 'waiting for the player to pay', paid: 'paid and visible to the player', waived: 'closed, not tracked',
};

export default function GiveStats({ detail, onDone }: { detail: MatchDetail; onDone: () => void }) {
  const { uid, toast } = useSupervisor();
  const { match, officers, give_stats: give, limits } = detail;
  const [officerId, setOfficerId] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [heatmap, setHeatmap] = useState(false);
  const [search, setSearch] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const free = officers.filter((o) => o.eligible && !o.team && o.players < limits.players_per_officer);
  const officer = free.find((o) => o.id === officerId) ?? null;
  const player = give.candidates.find((p) => p.player_id === playerId && !p.blocked) ?? null;
  // Someone else may take the officer or the player while this form is open.
  useEffect(() => { if (officerId && !officer) setOfficerId(''); if (playerId && !player) setPlayerId(''); }, [detail]);

  const words = search.trim().toLowerCase();
  const shown = give.candidates.filter((p) => !words || `${p.name} ${p.club} ${p.position}`.toLowerCase().includes(words));
  const owing = give.candidates.filter((p) => p.blocked).length;
  const tokens = player ? (heatmap ? player.tokens_with_heatmap : player.tokens) : 0;

  const send = async () => {
    if (!officer || !player) return;
    setBusy(true);
    try {
      await operationsApi.giveStats(uid, match.match_id, { dco_id: officer.id, player_id: player.player_id, heatmap });
      toast(`${officer.name} will track ${player.name}. The player needs ${plural(tokens, 'token')} to see the stats.`, 'success', 7000);
      setPlayerId('');
    } catch (error) {
      toast(errorText(error), 'error', 8000);
    } finally {
      setBusy(false);
      setConfirming(false);
      onDone();
    }
  };

  return (
    <div class="card">
      <SectionHead icon="fa-gift" title="Player without a request" note="1 player per match. The player pays tokens to see the stats." />
      {give.used ? (
        <p class="info-note"><i class="fas fa-circle-info" aria-hidden="true"></i> You have used your 1 player for this match: <strong>{give.used.player_name}</strong> ({plural(give.used.tokens, 'token')}{give.used.heatmap ? ', with heatmap' : ''}), {USED_STATUS[give.used.status] ?? give.used.status}.</p>
      ) : give.closed ? <p class="info-note">{give.closed}</p> : give.candidates.length === 0 ? <p class="sv-muted">Every listed player of this match already has a request or an officer.</p> : (
        <>
          {owing ? <p class="info-note" role="status" style="margin-bottom:.9rem;"><i class="fas fa-lock" aria-hidden="true"></i> {plural(owing, 'player')} cannot be chosen until earlier supervisor-given stats are cleared.</p> : null}
          <div class="form-group">
            <label for="sv-give-search">Player</label>
            <input id="sv-give-search" type="search" placeholder="Search name, club or position" value={search} onInput={(e) => setSearch((e.target as HTMLInputElement).value)} />
          </div>
          <div class="sv-pick-list" role="radiogroup" aria-label="Player">
            {shown.map((p) => (
              <label key={p.player_id} class={`sv-pick ${playerId === p.player_id ? 'on' : ''}`}>
                <input type="radio" name={`give-${match.match_id}`} checked={playerId === p.player_id} disabled={!!p.blocked || busy} onChange={() => setPlayerId(p.player_id)} />
                <span class="sv-shirt">{p.jersey_number || '–'}</span>
                <span class="sv-pick__main">
                  <strong>{p.name}</strong><span>{[p.position, p.club, p.lineup ? titleCase(p.lineup) : '', titleCase(p.level)].filter(Boolean).join(' · ')}</span>
                  {p.blocked ? <span class="sv-reason">{p.blocked}</span> : null}
                </span>
                {p.blocked ? <Tag tone="red">Outstanding</Tag> : <Tag tone="blue">{plural(heatmap ? p.tokens_with_heatmap : p.tokens, 'token')}</Tag>}
              </label>
            ))}
            {!shown.length ? <p class="sv-muted">No player matches this search.</p> : null}
          </div>
          <div class="form-group">
            <label for="sv-give-officer">Officer</label>
            <select id="sv-give-officer" value={officerId} onChange={(e) => setOfficerId((e.target as HTMLSelectElement).value)}>
              <option value="">{free.length ? 'Choose an officer' : 'No officer is free for this match'}</option>
              {free.map((o) => <option key={o.id} value={o.id}>{o.name}{o.players ? ` (${plural(o.players, 'player')} already)` : ''}</option>)}
            </select>
          </div>
          <label class="sv-toggle">
            <input type="checkbox" role="switch" checked={heatmap} onChange={(e) => setHeatmap((e.target as HTMLInputElement).checked)} />
            <span><strong>Heatmap {heatmap ? 'on' : 'off'}</strong><small>{heatmap ? 'The officer marks where each action happens. The player pays extra.' : 'Statistics only, without positions on the pitch.'}</small></span>
          </label>
          <button type="button" class="btn btn-primary" disabled={!officer || !player || busy} onClick={() => setConfirming(true)}>
            <i class="fas fa-paper-plane" aria-hidden="true"></i> Assign player
          </button>
        </>
      )}
      {confirming && officer && player ? (
        <ConfirmDialog title="Assign this player?" icon="fa-gift" busy={busy} confirmLabel="Assign player"
          message={`${officer.name} will track ${player.name}${heatmap ? ' with a heatmap' : ' without a heatmap'}. ${player.name} must pay ${plural(tokens, 'token')} before the stats appear. This uses your 1 player for this match.`}
          onCancel={() => { if (!busy) setConfirming(false); }} onConfirm={() => { void send(); }} />
      ) : null}
    </div>
  );
}
