/**
 * ProfileTab — club identity card, contacts, management team, headline
 * performance, recent results, bio and honours. Printable as a branded
 * one-page club profile; the public profile link can be copied for sharing.
 */
import { useMemo } from 'preact/hooks';
import EmptyState from '../components/EmptyState';
import ManagementModal, { COACH_POSITIONS } from '../components/ManagementModal';
import { PrintFooter, PrintHeader } from '../components/PrintFrame';
import {
  badgeFallback, clubBadge, clubEmail, clubFounded, clubGround, clubLevel, clubName, clubNickname, clubPhone, clubUid, copyText,
  fmtDate, getFlagUrl, hideOnError, imageFallback, profileCompleteness, resultOf,
} from '../lib/format';
import { useDashboard } from '../state/useClubDashboard';
import { useManagement } from '../state/useManagement';
import type { ManagementPerson } from '../types';

const num = (...values: unknown[]): number => {
  for (const value of values) { const n = Number(value); if (value !== null && value !== undefined && value !== '' && Number.isFinite(n)) return n; }
  return 0;
};

export default function ProfileTab() {
  const { data, uid, toast, failed, reload, goTab } = useDashboard();
  const { club, summaryStats: s, matches, achievements } = data;
  const mgmt = useManagement();
  const team = mgmt.team;

  const clubId = clubUid(club) || uid;
  const name = clubName(club);
  const level = clubLevel(club);
  const nickname = clubNickname(club);
  const founded = clubFounded(club);
  const ground = clubGround(club);
  const phone = clubPhone(club);
  const email = clubEmail(club);
  const whatsapp = String(club?.whatsapp || phone || '');
  const flag = getFlagUrl(club?.country);
  const completeness = profileCompleteness(club);

  const groups = useMemo(() => {
    const isCoach = (p: ManagementPerson) => COACH_POSITIONS.includes(p.position);
    return {
      directors: team.filter((m) => m.position === 'Director'),
      gms: team.filter((m) => m.position === 'General Manager'),
      tms: team.filter((m) => m.position === 'Team Manager'),
      coaches: team.filter(isCoach),
      others: team.filter((m) => !['Director', 'General Manager', 'Team Manager'].includes(m.position) && !isCoach(m)),
    };
  }, [team]);

  const played = num(s.matchesPlayed, s.matches_played);
  const wins = num(s.wins), draws = num(s.draws), losses = num(s.losses);
  const goalsFor = num(s.goalsFor, s.goals_for), goalsAgainst = num(s.goalsAgainst, s.goals_against);
  const metrics: Array<[string, number | string]> = [
    ['Matches', played], ['Wins', wins], ['Draws', draws], ['Losses', losses],
    ['Goals For', goalsFor], ['Goals Against', goalsAgainst],
    ['Clean Sheets', num(s.cleanSheets, s.clean_sheets)], ['Win Rate', played ? `${Math.round((wins / played) * 100)}%` : '—'],
  ];

  const renderMgmt = (list: ManagementPerson[], chip: (p: ManagementPerson) => string) => list.map((p) => (
    <div key={`${p.position}-${p.name}`} class="mgmt-person-row">
      <span class="mgmt-pos-chip">{chip(p)}</span>
      <span class="mgmt-name">{p.name}</span>
      <button type="button" class="mgmt-edit-btn no-print" aria-label={`Edit ${p.name}`} onClick={() => mgmt.edit(team.indexOf(p))}><i class="fas fa-pen" aria-hidden="true"></i></button>
    </div>
  ));
  const Row = ({ label, children, raw }: { label: string; children: preact.ComponentChildren; raw?: boolean }) => (
    <div class="detail-row"><span class="detail-label">{label}</span><span class={`detail-value${raw ? ' detail-value-raw' : ''}`}>{children}</span></div>
  );

  const copyProfileLink = async () => {
    if (!clubId) { toast('Club ID not available yet', 'error', 2500); return; }
    const profileUrl = `${window.location.origin}/clubs/${encodeURIComponent(clubId)}`;
    if (await copyText(profileUrl)) toast('Club profile link copied! Share it with players, scouts and other clubs.', 'success', 3000);
    else toast(`Copy this link: ${profileUrl}`, 'info', 12000);
  };

  return (
    <div class="profile-tab-content" data-print-area>
      <div class="action-btns no-print">
        <button type="button" class="action-btn btn-print" onClick={() => window.print()}><i class="fas fa-print" aria-hidden="true"></i> Print</button>
        <button type="button" class="action-btn btn-copy-link" onClick={() => { void copyProfileLink(); }}><i class="fas fa-link" aria-hidden="true"></i> Copy Link</button>
      </div>

      {mgmt.target !== null ? <ManagementModal key={String(mgmt.target)} person={mgmt.person} busy={mgmt.busy} onSave={mgmt.save} onDelete={mgmt.remove} onClose={mgmt.close} /> : null}

      <div class="card print-profile-first">
        <div class="card-title"><i class="fas fa-shield-halved" aria-hidden="true"></i> Club Profile</div>
        <PrintHeader title="Club Profile" />
        <div class="profile-section">
          <div>
            <div class="club-badge-wrap"><img class="club-badge-img" src={clubBadge(club)} alt={`${name} badge`} decoding="async" onError={imageFallback(badgeFallback(name))} /></div>
            <div class="profile-badge-meta">
              <div class="profile-id-on-badge">{clubId}</div>
              <div class="profile-complete-bar no-print" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness} aria-label="Profile completeness"><div class="profile-complete-fill" style={`width:${completeness}%;`}></div></div>
              <div class="profile-completion-pct no-print">{completeness}% complete</div>
              <div style="margin-top:.4rem;">
                <span class="badge badge-blue">{level || '—'}</span>
                {club?.is_verified ? <span class="verified-tick" style="margin-left:4px;"><i class="fas fa-check" aria-hidden="true"></i> Verified</span> : null}
              </div>
            </div>
          </div>
          <div>
            <div class="club-name">{name}</div>
            {nickname ? <div class="club-nick">"{nickname}"</div> : null}
            <div class="detail-grid">
              <Row label="Club ID" raw><span style="font-family:var(--mono);font-size:.78rem;">{clubId}</span></Row>
              {founded ? <Row label="Founded">{founded}</Row> : null}
              {club?.country ? <Row label="Country">{flag ? <img src={flag} class="flag-img" alt="" onError={hideOnError} /> : null}{club.country}</Row> : null}
              {ground ? <Row label="Home Ground">{ground}</Row> : null}
              {club?.has_secondary_stadium && club?.stadium2 ? <Row label="Second Ground">{club.stadium2}</Row> : null}
              {club?.league || club?.division ? <Row label="League / Division">{club.league || club.division}</Row> : null}
              {club?.is_registered && club?.cac_number ? <Row label="CAC Number" raw>{club.cac_number}</Row> : null}
              {club?.state ? <Row label="State">{club.state}</Row> : null}
              {club?.city ? <Row label="City / District">{club.city}</Row> : null}
              {club?.lga ? <Row label="LGA / Local Area">{club.lga}</Row> : null}
              {club?.jersey_color ? <Row label="Jersey Colour">{club.jersey_color}</Row> : null}
              {club?.website ? <Row label="Website" raw><a href={club.website} target="_blank" rel="noopener noreferrer">{club.website}</a></Row> : null}
              {email ? <Row label="Club Email" raw>{email}</Row> : null}
            </div>

            <div style="margin-top:.9rem;">
              <div class="sub-label" style="margin-bottom:.4rem;">Contact</div>
              {phone || whatsapp || email ? (
                <div class="contact-icons-row">
                  {phone ? <a href={`tel:${phone}`} class="contact-icon-btn contact-icon-phone"><i class="fas fa-phone" aria-hidden="true"></i> {phone}</a> : null}
                  {whatsapp ? <a href={`https://wa.me/${whatsapp.replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer" class="contact-icon-btn contact-icon-whatsapp"><i class="fab fa-whatsapp" aria-hidden="true"></i> WhatsApp</a> : null}
                  {email ? <a href={`mailto:${email}`} class="contact-icon-btn contact-icon-email"><i class="fas fa-envelope" aria-hidden="true"></i> {email}</a> : null}
                </div>
              ) : (
                <div class="cd-muted">No contact details yet. <button type="button" class="cd-link no-print" onClick={() => goTab('account', 'edit')}>Add them in Account</button></div>
              )}
            </div>

            <div class="mgmt-section">
              <div class="mgmt-head">
                <div class="sub-label">Management Team</div>
                <button type="button" class="btn btn-sm btn-outline no-print" onClick={mgmt.add}><i class="fas fa-plus" aria-hidden="true"></i> Add</button>
              </div>
              {team.length === 0 ? (
                <div style="font-size:.82rem;color:var(--text-light);padding:.5rem 0;">No management personnel added yet</div>
              ) : (
                <>
                  {groups.directors.length > 0 ? <div class="mgmt-role-group"><div class="mgmt-role-title">Directors</div>{renderMgmt(groups.directors, (p) => p.position)}</div> : null}
                  {groups.gms.length > 0 ? <div class="mgmt-role-group"><div class="mgmt-role-title">General Manager</div>{renderMgmt(groups.gms, () => 'GM')}</div> : null}
                  {groups.tms.length > 0 ? <div class="mgmt-role-group"><div class="mgmt-role-title">Team Manager</div>{renderMgmt(groups.tms, () => 'TM')}</div> : null}
                  {groups.coaches.length > 0 ? <div class="mgmt-role-group"><div class="mgmt-role-title">Coaching Staff</div>{renderMgmt(groups.coaches, (p) => p.position.split(' ')[0])}</div> : null}
                  {groups.others.length > 0 ? <div class="mgmt-role-group"><div class="mgmt-role-title">Other Staff</div>{renderMgmt(groups.others, (p) => p.position)}</div> : null}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-chart-bar" aria-hidden="true"></i> Club Performance Metrics</span>
          <button type="button" class="btn btn-sm btn-outline no-print" onClick={() => goTab('stats')}>Full Stats</button>
        </div>
        {failed.includes('summary') ? <EmptyState tone="error" compact title="Season statistics could not be loaded" onRetry={() => { void reload(['summary']); }} /> : (
          <div class="metrics-grid metrics-grid--8">
            {metrics.map(([label, value]) => <div key={label} class="metric-card"><div class="metric-val">{value}</div><div class="metric-lbl">{label}</div></div>)}
          </div>
        )}
      </div>

      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-history" aria-hidden="true"></i> Recent Match Results</span>
          <button type="button" class="btn btn-sm btn-outline no-print" onClick={() => goTab('stats', 'detailed')}>View All</button>
        </div>
        {failed.includes('matches') && !matches.length ? <EmptyState tone="error" compact title="Match results could not be loaded" onRetry={() => { void reload(['matches']); }} />
          : matches.length === 0 ? <EmptyState icon="fa-futbol" title="No results yet" hint="Results appear here once a tracked match has been approved." />
          : matches.slice(0, 5).map((m, index) => {
            const result = resultOf(m, club);
            return (
              <div class="fixture-card" key={m._id || m.id || m.match_id || index}>
                <div class="fixture-top">
                  <span class="fixture-title">{m.home_team || 'Home'} {m.home_score ?? '—'} – {m.away_score ?? '—'} {m.away_team || 'Away'}</span>
                  {result ? <span class={`badge ${result === 'W' ? 'badge-green' : result === 'L' ? 'badge-red' : 'badge-yellow'}`}>{result}</span> : null}
                </div>
                <div class="fixture-meta">
                  {m.date || m.match_date ? <span><i class="fas fa-calendar" aria-hidden="true"></i> {fmtDate(m.date || m.match_date)}</span> : null}
                  {m.competition ? <span><i class="fas fa-trophy" aria-hidden="true"></i> {m.competition}</span> : null}
                  {m.venue || m.venue_name ? <span><i class="fas fa-location-dot" aria-hidden="true"></i> {m.venue || m.venue_name}</span> : null}
                </div>
              </div>
            );
          })}
      </div>

      <div class="card">
        <div class="card-title" style="justify-content:space-between;">
          <span><i class="fas fa-book-open" aria-hidden="true"></i> Club History &amp; Bio</span>
          <button type="button" class="btn btn-sm btn-outline no-print" onClick={() => goTab('account', 'edit')}><i class="fas fa-pen" aria-hidden="true"></i> Edit</button>
        </div>
        {club?.bio ? <div class="bio-card"><p class="bio-text">{club.bio}</p></div> : <EmptyState compact icon="fa-book" title="No club bio added yet" />}
      </div>

      <div class="card">
        <div class="card-title"><i class="fas fa-trophy" aria-hidden="true"></i> Trophies &amp; Achievements</div>
        {achievements.length === 0 ? <EmptyState compact icon="fa-medal" title="No achievements recorded yet" />
          : achievements.map((a, index) => (
            <div key={index} class="achievement-item">
              <span class="achievement-icon"><i class="fas fa-trophy" aria-hidden="true"></i></span>
              <span style="flex:1;font-weight:600;">{typeof a === 'string' ? a : a.title || a.name}</span>
              {typeof a !== 'string' && a.year ? <span class="achievement-year">{a.year}</span> : null}
            </div>
          ))}
      </div>

      <PrintFooter />
    </div>
  );
}
