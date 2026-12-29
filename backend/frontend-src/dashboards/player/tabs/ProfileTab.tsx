/**
 * ProfileTab — the player's public-facing profile card.
 *
 * Verified identity fields are read-only here (they are locked once an
 * EnejiStats officer verifies them); contact details and photo are edited
 * from the Account tab. Printable as a confidential one-page profile.
 */
import { useMemo, useState } from 'preact/hooks';
import EmptyState from '../components/EmptyState';
import MatrixCard from '../components/MatrixCard';
import {
  calcAge, copyText, fmtDate, getFlagUrl, getPosGroup, hideOnError, imageFallback, initialsAvatar,
  playerCategory, playerCategoryKey, playerFullName, playerPhoto, playerPositionCategory, playerPositionDisplay, profileCompleteness as computeCompleteness, toNumber,
} from '../lib/format';
import { getMatchPerfBadge, getPerfClass, getPosSpecificProfileStats, getResultClass } from '../lib/matchStats';
import { matchPositionText, profilePositions } from '../lib/positions';
import { useDashboard } from '../state/usePlayerDashboard';

const onActivate = (action: () => void) => (event: KeyboardEvent) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); action(); }
};

export default function ProfileTab() {
  const { data, failed, toast, goTab } = useDashboard();
  const { player, activeContract, seasonStats, summaryStats, contactCard, achievements, matchData, clubHistory } = data;
  const [expandedMatch, setExpandedMatch] = useState<string | null>(null);
  const [dobBannerDismissed, setDobBannerDismissed] = useState(false);
  const [contactCardOpen, setContactCardOpen] = useState(false);

  const fullName = playerFullName(player);
  const photoUrl = playerPhoto(player);
  const playerId = String(player?.player_id || player?.user_id || player?._id || '');
  const playerPosition = profilePositions(player).primary;
  const positionCategoryName = playerPositionCategory(player);
  const playerRole = getPosGroup(playerPosition);
  const positionDisplay = playerPositionDisplay(player);
  const category = playerCategory(player) || '—';
  const catKey = playerCategoryKey(player);
  const catBadgeClass = `cat-${catKey}-badge`;
  const flagUrl = getFlagUrl(player?.nationality);
  const dobVisible = !!player?.dob_visible;
  const profileCompleteness = computeCompleteness(player);

  const posSpecificStats = useMemo(() => getPosSpecificProfileStats(playerRole, seasonStats, summaryStats), [playerRole, seasonStats, summaryStats]);
  const recentMatches = useMemo(() => [...matchData]
    .sort((a, b) => new Date(b.date || b.match_date || 0).getTime() - new Date(a.date || a.match_date || 0).getTime())
    .slice(0, 5), [matchData]);
  const toggleMatch = (id?: string) => setExpandedMatch((open) => (open === id ? null : id ?? null));

  const contactContextMsg = useMemo(() => {
    if (!contactCard || !player) return null;
    const cat = category;
    const club = player.current_club || 'Free Agent';
    if (contactCard.type === 'agent') {
      return `You are contacting ${contactCard.name || contactCard.agent_name || 'the agent'} of ${contactCard.agency || 'the agency'}, who represents ${fullName} (ID: ${playerId}, ${cat}, ${positionDisplay}, ${club}). Please identify yourself and state the nature of your enquiry.`;
    }
    if (contactCard.type === 'club') {
      return `This enquiry is directed to ${contactCard.club_name || contactCard.name || 'the club'} regarding player ${fullName} (ID: ${playerId}, ${cat}, ${positionDisplay}).`;
    }
    return `Direct contact for ${fullName} (ID: ${playerId}, ${cat}, ${positionDisplay}, ${club}).`;
  }, [contactCard, player, fullName, playerId, positionDisplay, category]);

  const handlePrint = () => window.print();
  const copyProfileLink = async () => {
    if (!playerId) { toast('Player ID not available yet', 'error', 2500); return; }
    const profileUrl = `${window.location.origin}/players/${encodeURIComponent(playerId)}`;
    if (await copyText(profileUrl)) toast('Profile link copied! Share it so scouts can view your card.', 'success', 3000);
    else toast(`Copy this link: ${profileUrl}`, 'info', 12000);
  };

  return (
    <>
          <div class="action-btns no-print">
              <button type="button" class="action-btn btn-print" onClick={handlePrint}><i class="fas fa-print"></i> Print</button>
              <button type="button" class="action-btn btn-copy-link" onClick={copyProfileLink}><i class="fas fa-link"></i> Copy Link</button>
            </div>


          
          <div class="profile-tab-content">

              
              {!dobVisible && !dobBannerDismissed && <div class="dob-hidden-banner no-print">
                  <div class="dob-hidden-banner-icon"><i class="fas fa-eye-slash"></i></div>
                  <div class="dob-hidden-banner-body">
                    <div class="dob-hidden-banner-title">Date of Birth is Hidden from Scouts</div>
                    <div class="dob-hidden-banner-desc">Your date of birth is currently not visible to scouts, agents, or clubs. Showing your date of birth can improve your chances of being discovered for age-appropriate opportunities.</div>
                    <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.5rem;">
                      <button class="dob-hidden-banner-cta" onClick={()=>goTab('account')}><i class="fas fa-toggle-on"></i> Turn On in Privacy Settings</button>
                      <button style="background:none;border:none;color:#92400e;font-size:0.72rem;cursor:pointer;text-decoration:underline;" onClick={()=>setDobBannerDismissed(true)}>Dismiss for now</button>
                    </div>
                  </div>
                </div>}

              
              <div class="card print-profile-first" data-print-profile>
                <div class="card-title"><i class="fas fa-user"></i> Player Profile</div>
                <div class="print-header">
                  <div class="print-header-top">
                    <div><div class="print-header-logo">EnejiStats</div><div class="print-header-tagline">Africa's Football Intelligence Platform</div></div>
                    <span class="print-header-confidential">CONFIDENTIAL</span>
                  </div>
                  <div class="print-header-player">{fullName} — {positionDisplay} — {category} — ID: {playerId}</div>
                </div>
                <div class="profile-section">
                  <div class="profile-left-col">
                    <div class="profile-photo-wrap">
                      <img class="profile-photo" src={photoUrl} alt={fullName} onError={imageFallback(initialsAvatar(fullName))} />
                    </div>
                    <div class="profile-photo-card-meta">
                      <div class="profile-id-on-photo">{playerId}</div>
                      <div class="profile-complete-bar"><div class="profile-complete-fill" style={`width:${profileCompleteness}%;`}></div></div>
                      <div class="profile-completion-pct">{profileCompleteness}% complete</div>
                      <span class={`profile-category-badge-photo category-badge ${catBadgeClass}`}>{category}</span>
                      <div style="margin-top:0.5rem;display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap;justify-content:center;">
                        <div class="player-name">{fullName}</div>
                        {player?.is_verified && <span class="verified-tick" title="Verified">✓</span>}
                      </div>
                    </div>
                  </div>

                  <div class="profile-right-col">
                    
                    <div class="detail-grid">
                      <div class="detail-row"><span class="detail-label">Full Name</span><span class="detail-value">{fullName}</span></div>
                      {dobVisible && player?.dob ? <div class="detail-row">
                          <span class="detail-label">Date of Birth</span>
                          <span class="detail-value">{fmtDate(player?.dob)} (Age {calcAge(player?.dob)||'—'})</span>
                        </div> : ''}
                      {(player?.nationality) && <div class="detail-row">
                        <span class="detail-label">Nationality</span>
                        <span class="detail-value">{flagUrl?<img class="flag-img" src={flagUrl} alt="" onError={hideOnError} />:''} {player?.nationality}</span>
                      </div>}
                      {player?.gender && <div class="detail-row"><span class="detail-label">Gender</span><span class="detail-value">{player.gender.charAt(0).toUpperCase()+player.gender.slice(1)}</span></div>}
                      {player?.height && <div class="detail-row"><span class="detail-label">Height</span><span class="detail-value detail-value-raw">{player.height}cm</span></div>}
                      {player?.weight && <div class="detail-row"><span class="detail-label">Weight</span><span class="detail-value detail-value-raw">{player.weight}kg</span></div>}
                      {positionDisplay && <div class="detail-row"><span class="detail-label">Position</span><span class="detail-value detail-value-raw" title="Primary position, with secondary positions in brackets">{positionDisplay}</span></div>}
                      {positionCategoryName && <div class="detail-row"><span class="detail-label">Position Category</span><span class="detail-value">{positionCategoryName}</span></div>}
                      {(player?.preferred_foot||player?.dominant_foot||player?.dominantFoot) && <div class="detail-row"><span class="detail-label">Preferred Foot</span><span class="detail-value">{player?.preferred_foot||player?.dominant_foot||player?.dominantFoot}</span></div>}
                      <div class="detail-row"><span class="detail-label">Current Club</span><span class="detail-value">{player?.current_club||player?.club||'Free Agent'}</span></div>
                      <div class="detail-row"><span class="detail-label">Current Agent</span><span class="detail-value">{activeContract?<>{activeContract.agent_name} {activeContract.is_verified?<span class="verified-tick" style="font-size:0.65rem;">✓</span>:''}</>:'Unrepresented'}</span></div>
                      {activeContract && <div class="detail-row"><span class="detail-label">Contract Expiry</span><span class="detail-value">{fmtDate(activeContract.end_date)}</span></div>}
                      {player?.phone && <div class="detail-row"><span class="detail-label">Phone</span><span class="detail-value detail-value-raw">{player.phone}</span></div>}
                      {player?.whatsapp && <div class="detail-row"><span class="detail-label">WhatsApp</span><span class="detail-value detail-value-raw">{player.whatsapp}</span></div>}
                      {player?.instagram && <div class="detail-row"><span class="detail-label">Instagram</span><span class="detail-value detail-value-raw">{player.instagram}</span></div>}
                      {player?.twitter && <div class="detail-row"><span class="detail-label">Twitter / X</span><span class="detail-value detail-value-raw">{player.twitter}</span></div>}
                    </div>

                    
                    <div class="stats-row-cards" style="margin-top:0.75rem;">
                      <div class="stat-overview-card">
                        <div style="color:var(--primary);font-size:1rem;margin-bottom:0.15rem;"><i class="fas fa-calendar-check"></i></div>
                        <div class="stat-ov-value" style="font-size:1.4rem;">{summaryStats?.matchesPlayed||0}</div>
                        <div class="stat-ov-label">Matches</div>
                      </div>
                      <div class="stat-overview-card">
                        <div style="color:var(--primary);font-size:1rem;margin-bottom:0.15rem;"><i class="fas fa-clock"></i></div>
                        <div class="stat-ov-value" style="font-size:1.4rem;">{(seasonStats?.minutes_played_total||seasonStats?.minutes_played||0)}'</div>
                        <div class="stat-ov-label">Min Played</div>
                      </div>
                      <div class="stat-overview-card">
                        <div style="color:var(--primary);font-size:1rem;margin-bottom:0.15rem;"><i class="fas fa-star"></i></div>
                        <div class="stat-ov-value" style="font-size:1.4rem;">{summaryStats?.averageRating?toNumber(summaryStats.averageRating).toFixed(1)+'/10':'—'}</div>
                        <div class="stat-ov-label">Avg Rating</div>
                      </div>
                      {posSpecificStats.map(([icon,label,val]) => <div key={label} class="stat-overview-card">
                          <div style="color:var(--primary);font-size:1rem;margin-bottom:0.15rem;"><i class={'fas '+icon}></i></div>
                          <div class="stat-ov-value" style="font-size:1.4rem;">{val}</div>
                          <div class="stat-ov-label">{label}</div>
                        </div>)}
                    </div>

                    
                    <div class="contact-card">
                      <button type="button" class="contact-card-header" aria-expanded={contactCardOpen} onClick={()=>setContactCardOpen(p=>!p)}>
                        <span><i class="fas fa-address-book"></i> Contact Information {contactCard?.type==='agent'?'(Via Agent)':contactCard?.type==='club'?'(Via Club)':'(Direct)'}</span>
                        <i class={`fas fa-chevron-${contactCardOpen?'up':'down'}`}></i>
                      </button>
                      {contactCardOpen && <div class="contact-card-body">
                          {contactContextMsg && <div class="contact-context-msg"><i class="fas fa-info-circle"></i> {contactContextMsg}</div>}
                          <div class="contact-icons-row">
                            {(contactCard?.phone||player?.phone) && <a class="contact-icon-btn contact-phone" href={`tel:${contactCard?.phone||player?.phone}`} title="Call Phone" ><i class="fas fa-phone"></i></a>}
                            {(contactCard?.whatsapp||player?.whatsapp) && <a class="contact-icon-btn contact-whatsapp" href={`https://wa.me/${String(contactCard?.whatsapp||player?.whatsapp||'').replace(/\D/g,'')}?text=${encodeURIComponent('Hello '+fullName+', I am enquiring from EnejiStats regarding '+fullName+' (ID: '+playerId+', '+positionDisplay+'). My name is [Your Name] and I am contacting on behalf of [Your Organisation].')}`} target="_blank" rel="noopener noreferrer" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>}
                            {(contactCard?.email||player?.email) && <a class="contact-icon-btn contact-email" href={`mailto:${contactCard?.email||player?.email}?subject=Enquiry%20regarding%20${encodeURIComponent(fullName)}%20(${playerId})`} title="Email"><i class="fas fa-envelope"></i></a>}
                          </div>
                        </div>}
                    </div>
                  </div>
                </div>
              </div>

              
              <div class="card profile-bio-card">
                <div class="card-title"><i class="fas fa-user-tag"></i> Player Bio</div>
                {player?.bio ? <div class="bio-card">
                    <p class="bio-text">{player.bio}</p>
                  </div> : <div class="empty-state"><i class="fas fa-pen"></i><div>No bio available yet</div></div>}
              </div>

              
              <div class="card profile-achievements-card">
                <div class="card-title" style="justify-content:space-between;">
                  <span><i class="fas fa-trophy"></i> Achievements & Awards</span>
                </div>
                <div class="profile-achievements-list">
                  {achievements.length===0 ? <EmptyState icon="fa-medal" title={failed.includes('achievements') ? 'Achievements could not be loaded' : 'No achievements recorded yet'} tone={failed.includes('achievements') ? 'error' : 'empty'} /> :
                    achievements.map((rawAchievement, index) => {
                      const a = rawAchievement;
                      return <div key={a.id || a._id || index} class="achievement-card">
                        <div class="achievement-icon"><i class={`fas ${a.icon}`} style="color:white;"></i></div>
                        <div class="achievement-body">
                          <div class="achievement-title">{a.title}</div>
                          {a.category ? <span class="achievement-badge">{a.category}</span> : ''}
                          {a.description ? <div class="achievement-desc">{a.description}</div> : ''}
                          {(a.date || a.organizer) ? <div class="achievement-meta">
                            {a.date ? <span><i class="fas fa-calendar"></i> {fmtDate(a.date)}</span> : ''}
                            {a.organizer ? <span><i class="fas fa-building"></i> {a.organizer}</span> : ''}
                          </div> : ''}
                        </div>
                      </div>;
                    })
                  }
                </div>
              </div>

              
              <div class="card">
                <div class="card-title" style="justify-content:space-between;">
                  <span><i class="fas fa-futbol"></i> Recent Match Results</span>
                  <button class="btn btn-sm btn-outline" onClick={()=>goTab('matchcentre')}>View All</button>
                </div>
                {matchData.length===0 ? <div class="empty-state" style="padding:1rem;"><i class="fas fa-calendar-times"></i><div>No matches yet</div></div> :
                  recentMatches.map(m => <div key={m._id||m.id} class="match-card" role="button" tabIndex={0} aria-expanded={expandedMatch===(m._id||m.id)} onKeyDown={onActivate(()=>toggleMatch(m._id||m.id))} onClick={()=>toggleMatch(m._id||m.id)}>
                      <div class="match-card-header">
                        <span class="match-teams-display">{m.home_team} vs {m.away_team}</span>
                        <span class="match-score-display">{m.home_score??'?'} – {m.away_score??'?'}</span>
                        <span class={`result-badge ${getResultClass(m.result)}`}>{m.result||'?'}</span>
                        {m.performance_score?<span class={`perf-score ${getPerfClass(m.performance_score)}`}>{toNumber(m.performance_score).toFixed(1)}/10</span>:''}
                      </div>
                      <div class="match-card-meta">
                        <span><i class="fas fa-calendar"></i> {fmtDate(m.date||m.match_date)}</span>
                        {m.competition?<span><i class="fas fa-trophy"></i> {m.competition}</span>:''}
                        {matchPositionText(m) ? <span title="Position played in this match"><i class="fas fa-tshirt"></i> {matchPositionText(m)}</span> : ''}
                        <span><i class="fas fa-clock"></i> {m.minutes_played ?? 0}'</span>
                        <span><i class="fas fa-futbol"></i> {m.stats?.goals||m.goals||0}G / {m.stats?.assists||m.assists||0}A</span>
                      </div>
                      {expandedMatch===(m._id||m.id) && <div style="margin-top:0.75rem;border-top:1px solid #f0f4f8;padding-top:0.75rem;">
                          <MatrixCard title="Match Stats" stats={m.stats||{}} goalBreakdown={m.goal_breakdown||null} performanceBadge={m.performance_score?getMatchPerfBadge(m.performance_score):null} posGroup={getPosGroup(String(m.start_position || m.position || playerPosition))} />
                        </div>}
                    </div>)
                }
              </div>

              
              <div class="card">
                <div class="card-title"><i class="fas fa-history"></i> Club History</div>
                {clubHistory.length === 0 ? <div class="empty-state"><i class="fas fa-building"></i><div>No club history recorded</div></div> : <div class="club-history-list">
                    {clubHistory.map(ch => <div key={ch._id||ch.club} class="club-history-item">
                        <div class="club-history-logo" style={`background:#${ch.color||'004aad'};color:white;`}>
                          {ch.logo ? <img src={ch.logo} alt={ch.club} style="width:44px;height:44px;border-radius:50%;object-fit:cover;" onError={hideOnError} /> : (ch.initials||ch.club?.substring(0,2)||'FC')}
                        </div>
                        <div class="club-history-info">
                          <div class="club-history-name">{ch.club||ch.club_name}</div>
                          <div class="club-history-country">{ch.country||'—'}</div>
                        </div>
                        <div class="club-history-years">{ch.from||'—'} – {ch.to||'Now'}</div>
                      </div>)}
                  </div>}
              </div>

            </div>
    </>
  );
}
