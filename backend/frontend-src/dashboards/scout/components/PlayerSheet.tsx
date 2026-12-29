/** PlayerSheet — full view of one player: profile, statistics and the scout's actions. */
import { formatPositions } from '../lib/positions';
import PlayerInsights from './PlayerInsights';
import { useState } from 'preact/hooks';
import { formatDate, titleCase } from '../lib/format';
import { placeOf } from '../lib/normalize';
import { useScout } from '../state/useScout';
import type { ScoutPlayer } from '../types';
import BgcModal from './BgcModal';
import ModalDrawer from './ModalDrawer';
import ReportModal from './ReportModal';
import StatsPanel from './StatsPanel';
import { Avatar, KV, Tag } from './ui';

export default function PlayerSheet({ player, onClose }: { player: ScoutPlayer; onClose: () => void }) {
  const { isWatched, toggleWatch, watchBusy, inCompare, toggleCompare } = useScout();
  const [bgc, setBgc] = useState(false);
  const [report, setReport] = useState(false);
  const watched = isWatched(player.id);
  return (
    <ModalDrawer title="Player profile" onClose={onClose} width={680} labelId="sc-player">
      <div class="sc-profile-photo">
        <Avatar name={player.name} photo={player.photo} size={84} />
        <div>
          <h4 style="font-size:1.15rem;font-weight:900;">{player.name}</h4>
          <div class="sc-chips">
            {player.position ? <span class="sc-chip sc-chip--pos" title="Registered positions: primary, then secondary in brackets">{formatPositions(player.position, player.otherPositions)}</span> : null}
            {player.verified ? <Tag tone="green" icon="fa-circle-check">Verified</Tag> : null}
          </div>
          <div class="sc-muted sc-mono">{player.id}</div>
        </div>
      </div>
      <KV rows={[
        ['Club', player.club || 'No club'], ['Level', titleCase(player.level)], ['Position category', titleCase(player.positionGroup)],
        ['Nationality', player.nationality], ['Location', placeOf(player)],
        ['Date of birth', player.ageHidden ? `Hidden by player${player.ageRange ? ` (age range ${player.ageRange})` : ''}` : player.dob ? `${formatDate(player.dob)}${player.age !== null ? ` (${player.age})` : ''}` : ''],
        ['Gender', titleCase(player.gender)], ['Preferred foot', titleCase(player.foot)],
        ['Height', player.height ? `${player.height} cm` : ''], ['Weight', player.weight ? `${player.weight} kg` : ''],
        ['Representation', player.hasAgent ? 'Has an agent' : 'No agent on record'],
      ]} />
      {player.bio ? <><h3 class="sc-sub">About</h3><p class="sc-prose">{player.bio}</p></> : null}
      <h3 class="sc-sub">Season statistics</h3>
      <StatsPanel playerId={player.id} />
      <PlayerInsights playerId={player.id} playerName={player.name} />
      <div class="btn-row sc-actions--sticky">
        <button type="button" class={`btn btn-sm ${watched ? 'btn-warn-outline' : 'btn-outline'}`} disabled={watchBusy === player.id} onClick={() => { void toggleWatch(player); }}>
          <i class={`${watched ? 'fas' : 'far'} fa-star`} aria-hidden="true"></i> {watched ? 'Remove from watchlist' : 'Add to watchlist'}
        </button>
        <button type="button" class="btn btn-outline btn-sm" onClick={() => toggleCompare(player)}><i class="fas fa-scale-balanced" aria-hidden="true"></i> {inCompare(player.id) ? 'Remove from comparison' : 'Compare'}</button>
        <button type="button" class="btn btn-outline btn-sm" onClick={() => setBgc(true)}><i class="fas fa-user-shield" aria-hidden="true"></i> Background check</button>
        <a class="btn btn-ghost btn-sm" href={`/player-profile?id=${encodeURIComponent(player.id)}`} target="_blank" rel="noopener"><i class="fas fa-up-right-from-square" aria-hidden="true"></i> Public page</a>
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setReport(true)}><i class="fas fa-file-pen" aria-hidden="true"></i> Write report</button>
      </div>
      {bgc ? <BgcModal subjectId={player.id} subjectType="player" subjectName={player.name} onClose={() => setBgc(false)} /> : null}
      {report ? <ReportModal preset={{ type: 'player', player }} onClose={() => setReport(false)} /> : null}
    </ModalDrawer>
  );
}
