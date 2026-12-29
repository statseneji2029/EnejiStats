/** ClubSheet — one club's profile and recorded numbers, with background check and report actions. */
import { useState } from 'preact/hooks';
import { searchApi } from '../api';
import { titleCase } from '../lib/format';
import { placeOf, statLabel, statValue } from '../lib/normalize';
import { useLoad } from '../state/useLoad';
import type { Dict, ScoutClub } from '../types';
import BgcModal from './BgcModal';
import ModalDrawer from './ModalDrawer';
import ReportModal from './ReportModal';
import { Avatar, KV, Loadable, Tag } from './ui';

export default function ClubSheet({ club, onClose }: { club: ScoutClub; onClose: () => void }) {
  const stats = useLoad<Dict>((signal) => searchApi.clubStats(club.id, signal), [club.id]);
  const [bgc, setBgc] = useState(false);
  const [report, setReport] = useState(false);
  return (
    <ModalDrawer title="Club profile" onClose={onClose} width={640} labelId="sc-club">
      <div class="sc-profile-photo">
        <Avatar name={club.name} photo={club.logo} size={84} square />
        <div>
          <h4 style="font-size:1.15rem;font-weight:900;">{club.name}</h4>
          <div class="sc-chips">
            {club.category ? <Tag tone="blue">{titleCase(club.category)}</Tag> : null}
            {club.verified ? <Tag tone="green" icon="fa-circle-check">Verified</Tag> : null}
            {club.status ? <Tag tone="grey">{titleCase(club.status)}</Tag> : null}
          </div>
          <div class="sc-muted sc-mono">{club.id}</div>
        </div>
      </div>
      <KV rows={[['Nickname', club.nickname], ['League', club.league], ['Founded', club.founded], ['Location', placeOf(club)], ['Address', club.address]]} />
      {club.bio ? <><h3 class="sc-sub">About</h3><p class="sc-prose">{club.bio}</p></> : null}
      <h3 class="sc-sub">Recorded numbers</h3>
      <Loadable state={stats} label="Club numbers">
        {(data) => (
          <dl class="sc-facts">
            <div><dt>Registered squad</dt><dd>{Number(data.squad_count) || 0}</dd></div>
            {Object.entries((data.stats ?? {}) as Record<string, unknown>).filter(([, value]) => typeof value === 'number').map(([key, value]) => (
              <div key={key}><dt>{statLabel(key)}</dt><dd>{statValue(value as number)}</dd></div>
            ))}
          </dl>
        )}
      </Loadable>
      <div class="btn-row sc-actions--sticky">
        <a class="btn btn-ghost btn-sm" href={`/club-profile?id=${encodeURIComponent(club.id)}`} target="_blank" rel="noopener"><i class="fas fa-up-right-from-square" aria-hidden="true"></i> Public page</a>
        <button type="button" class="btn btn-outline btn-sm" onClick={() => setBgc(true)}><i class="fas fa-user-shield" aria-hidden="true"></i> Background check</button>
        <button type="button" class="btn btn-primary btn-sm" onClick={() => setReport(true)}><i class="fas fa-file-pen" aria-hidden="true"></i> Write report</button>
      </div>
      {bgc ? <BgcModal subjectId={club.id} subjectType="club" subjectName={club.name} onClose={() => setBgc(false)} /> : null}
      {report ? <ReportModal preset={{ type: 'club', club }} onClose={() => setReport(false)} /> : null}
    </ModalDrawer>
  );
}
