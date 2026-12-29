// @ts-nocheck — ported from the original EnejiStats stats page; logic preserved line for line.
/**
 * StatsTab — season summary, per-match statistics, action map and timeline,
 * key performance metrics, printable A4 report and the shareable match PNG.
 *
 * Data source: GET /api/player/{uid}/stats/summary (tracker-backed season
 * totals and match records) plus profile, contracts, achievements and
 * contact card for the print-only profile page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { apiCall, redirectToLogin } from '../api';
import EnejiLoader from '../components/EnejiLoader';
import { copyText, imageFallback, initialsAvatar } from '../lib/format';
import { useDashboard } from '../state/usePlayerDashboard';
import {
  fmtDate, calcAge, getFlagUrl, getRoleFromPosition, normalizePlayerCategory, toNumber, formatScore, pct, getResultClass, getPerfClass, readStat, getDerivedMetricData, getDerivedMetrics, getPosSpecificProfileStats, getMatchDerivedStats, readFirst, matchId, matchDate, matchTeamName, matchScore, matchStatusLabel, namedAgentName, hasDisplayValue, venueName, venueAddress, matchMinutes, formatMinutesPlayed,
} from './stats/engine';
import {
  createMatchPngFile, downloadMatchPngFile, shareMatchPng,
} from './stats/shareCard';
import { MatrixCard } from './stats/components';
import CareerHistory from '../components/CareerHistory';
import Heatmap from '../components/Heatmap';
import { matchPositionText, profilePositions } from '../lib/positions';
import './stats/stats.css';

const PLAYER_ENDPOINTS = {
  profile: uid => `/player/${encodeURIComponent(uid)}/profile`,
  statsSummary: uid => `/player/${encodeURIComponent(uid)}/stats/summary`,
  contracts: uid => `/player/${encodeURIComponent(uid)}/contracts`,
  contactCard: uid => `/player/${encodeURIComponent(uid)}/contact-card`,
  achievements: uid => `/player/${encodeURIComponent(uid)}/achievements`,
};

export default function StatsTab({ active }: { active: boolean }) {
  const { uid: dashboardUid, toast: addToast } = useDashboard();
  const [authState, setAuthState] = useState('loading');
  const [player, setPlayer] = useState(null);
  const [seasonStats, setSeasonStats] = useState({});
  const [summaryStats, setSummaryStats] = useState({});
  const [seasonMetricBreakdown, setSeasonMetricBreakdown] = useState({});
  const [matchData, setMatchData] = useState([]);
  const [careerHistory, setCareerHistory] = useState(null);
  const [availableMetricKeys, setAvailableMetricKeys] = useState(new Set());
  const [achievements, setAchievements] = useState([]);
  const [activeContract, setActiveContract] = useState(null);
  const [contactCard, setContactCard] = useState(null);
  const [contactCardOpen, setContactCardOpen] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [dobVisible, setDobVisible] = useState(false);
  const [statsSubTab, setStatsSubTab] = useState('summary');
  const [statsFilter] = useState('all');
  const [statsAvgMode, setStatsAvgMode] = useState(false);
  const [currentMatchIdx, setCurrentMatchIdx] = useState(0);
   const [printSelectionOrder, setPrintSelectionOrder] = useState([]);
  const rootRef = useRef(null);

  // ── AUTH + DATA LOAD ──
  const loadDashboardData = useCallback(async (silent = false) => {
    if (!silent) setAuthState('loading');
    setLoadError('');
    try {
      const uid = dashboardUid;

      const [profileResponse, summaryResponse, contractsResponse, achievementsResponse] = await Promise.all([
        apiCall(PLAYER_ENDPOINTS.profile(uid)),
        apiCall(PLAYER_ENDPOINTS.statsSummary(uid)),
        apiCall(PLAYER_ENDPOINTS.contracts(uid)),
        apiCall(PLAYER_ENDPOINTS.achievements(uid)),
      ]);

      // Pull the same contact-card source used by the Player Dashboard My Profile tab.
      // A contact-card failure must not prevent the Stats tab itself from loading.
      let contactCardResponse = null;
      try {
        contactCardResponse = await apiCall(PLAYER_ENDPOINTS.contactCard(uid));
      } catch (_) {
        contactCardResponse = null;
      }

      const profileData = profileResponse?.player || profileResponse;
      const summaryData = summaryResponse || {};
      const contractsData = contractsResponse || {};
      const achievementsData = achievementsResponse || {};

      setPlayer(profileData);
      setDobVisible(profileData?.dob_visible ?? false);
      setSeasonStats(summaryData.seasonStats || summaryData.season_stats || {});
      setSummaryStats(summaryData.summary || {});
      setSeasonMetricBreakdown(summaryData.seasonMetricBreakdown || summaryData.season_metric_breakdown || summaryData.summary?.metricBreakdown || summaryData.summary?.metric_breakdown || {});
      setAvailableMetricKeys(new Set(
        summaryData.summary?.availableMetricKeys ||
        summaryData.summary?.available_metric_keys ||
        []
      ));
      // The stats summary endpoint is the single source for the stats tab:
      // it returns the same normalized tracker-backed match records used to
      // calculate season totals, including event times and heatmap data.
      const matchesData = summaryData.matchData || summaryData.match_data || summaryData.matches || [];
      setMatchData(Array.isArray(matchesData) ? matchesData : []);
      setCareerHistory(summaryData.careerHistory || summaryData.career_history || null);
      setActiveContract(contractsData.active_contract || null);
      const contactData = contactCardResponse || {};
      setContactCard(contactData?.contact_card || contactData?.contactCard || contactData || null);
      setAchievements(Array.isArray(achievementsData) ? achievementsData : (achievementsData.achievements || []));
      setAuthState('authenticated');
    } catch (error) {
      if (error.status === 401) { redirectToLogin(); return; }
      if (silent) return;   // keep showing the last good data
      setLoadError(error?.message || 'Unable to load player statistics.');
      setAuthState('error');
    }
  }, [dashboardUid]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  useEffect(() => {
    const onUnlocked = () => { loadDashboardData(true); };
    window.addEventListener('eneji:stats-unlocked', onUnlocked);
    return () => window.removeEventListener('eneji:stats-unlocked', onUnlocked);
  }, [loadDashboardData]);

  // Returning to the tab picks up newly verified matches without a loading flash.
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) loadDashboardData(true);
    wasActive.current = active;
  }, [active, loadDashboardData]);

  // Print: reveal the all-matches section for the print run, then restore it.
  useEffect(() => {
    if (!active) return undefined;
    const reset = (display) => () => {
      const root = rootRef.current;
      if (!root) return;
      const allMatches = root.querySelector('.print-all-matches');
      if (allMatches) allMatches.style.display = display;
      const profilePage = root.querySelector('.print-profile-first');
      if (profilePage) { profilePage.removeAttribute('data-print-fit'); profilePage.style.removeProperty('--print-profile-scale'); }
    };
    const before = reset('block');
    const after = reset('none');
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, [active]);

  // ── COMPUTED ──
  const photoUrl = player?.photo_url || player?.photo || player?.profile_image || player?.profileImage || initialsAvatar(`${player?.first_name||player?.firstName||'P'} ${player?.last_name||player?.lastName||''}`);
  const fullName = [player?.firstName||player?.first_name, player?.middleName||player?.middle_name, player?.lastName||player?.last_name].filter(Boolean).join(' ') || 'Player';
  const shortName = `${player?.firstName||player?.first_name||''} ${player?.lastName||player?.last_name||''}`.trim();
  // Registered positions: one primary outside the bracket, secondaries inside (lib/positions.ts).
  const registeredPositions = profilePositions(player);
  const playerPosition = registeredPositions.primary;
  const playerRole = getRoleFromPosition(playerPosition);
  // The position actually played in a match — "LB (CM)": started at LB, moved to CM.
  const matchPosition = (match) => matchPositionText(match, playerPosition);
  const matchRolePosition = (match) => readFirst(match, ['start_position','main_position','position','player_position','role'], playerPosition);
  const playerCategory = normalizePlayerCategory(
    player?.player_category || player?.playerCategory || player?.playing_category ||
    player?.playingCategory ||
    player?.category || player?.level || player?.matchCategory || 'professional'
  );
  const playerLevel = readFirst(player, [
    'player_level','playerLevel','playing_level','playingLevel','level'
  ], '');
  const catKey = playerCategory.replace(/[\s_]/g, '-');
  const catBadgeClass = `cat-${catKey}-badge`;
  const flagUrl = getFlagUrl(player?.nationality);
  const positionDisplay = registeredPositions.display;
  const namedAgent = namedAgentName(activeContract);
  const contractDays = namedAgent && activeContract?.end_date ? Math.max(0, Math.ceil((new Date(activeContract.end_date) - Date.now()) / 86400000)) : 0;
  const playerId = player?.player_id || player?.user_id || player?._id || '';
  const hasMatchData = Array.isArray(matchData) && matchData.length > 0;
  const profileCategoryValue = player?.player_category || player?.playerCategory ||
    player?.playing_category || player?.playingCategory || player?.category;
  const hasProfileCategory = hasDisplayValue(profileCategoryValue);

  const profileCompleteness = useMemo(() => {
    if (!player) return 0;
    const fields = [player.first_name||player.firstName, player.last_name||player.lastName, player.dob, player.nationality, player.height, player.preferred_position||player.preferredPosition, player.bio, player.phone, player.photo_url||player.photo||player.profileImage, player.current_club||player.club];
    return Math.round((fields.filter(Boolean).length / fields.length) * 100);
  }, [player]);

  const radarData = useMemo(() => {
    const s = seasonStats; const mp = summaryStats.matchesPlayed || 1; const d = getDerivedMetricData(s);
    const norm = (v, max) => Math.min((v/mp/max)*10, 10);
    if (playerRole === 'Goalkeeper') return [norm(d.saves,8), norm(d.completedPasses,20), norm((d.tacklesWon||0)+(d.aerialWon||0),6), Math.min((d.saves/Math.max(d.shotsFaced,1))*10,10), Math.max(0,10-norm((readStat(s,['yellow_cards'])||0)+(readStat(s,['red_cards'])||0)*3,2))];
    return [norm(d.goalContributions,3), norm(d.completedPasses,30), norm((d.tacklesWon||0)+(readStat(s,['interceptions'])||0),10), norm((d.saves||0)+(d.cleanSheets||0),5), Math.max(0,10-norm((readStat(s,['yellow_cards'])||0)+(readStat(s,['red_cards'])||0)*3,3))];
  }, [seasonStats, summaryStats, playerRole]);
  const radarLabels = playerRole==='Goalkeeper' ? ['Saves','Passing','Defence','Save%','Discipline'] : ['Attack','Passing','Defence','GK/Clean','Discipline'];

  const posSpecificStats = useMemo(() => getPosSpecificProfileStats(playerRole, seasonStats, summaryStats, playerCategory), [playerRole, seasonStats, summaryStats, playerCategory]);

  // Same contact-context logic as the Player Dashboard My Profile tab.
  const contactContextMsg = useMemo(() => {
    if (!contactCard || !player) return null;
    const pid = playerId;
    const cat = player.playing_category || player.category || '—';
    const pos = positionDisplay;
    const club = player.current_club || player.club || 'Free Agent';
    const pName = fullName;
    if (contactCard.type === 'agent') {
      return `You are contacting ${contactCard.name||contactCard.agent_name||'the agent'} of ${contactCard.agency||'the agency'}, who represents ${pName} (ID: ${pid}, ${cat}, ${pos}, ${club}). Please identify yourself and state the nature of your enquiry.`;
    } else if (contactCard.type === 'club') {
      return `This enquiry is directed to ${contactCard.club_name||contactCard.name||'the club'} regarding player ${pName} (ID: ${pid}, ${cat}, ${pos}).`;
    }
    return `Direct contact for ${pName} (ID: ${pid}, ${cat}, ${pos}, ${club}).`;
  }, [contactCard, player, fullName, playerId, positionDisplay]);

  const keyPerformanceMetrics = useMemo(() => {
    const seen = new Set();
    return getDerivedMetrics(playerRole, seasonStats, summaryStats?.averageRating)
      .filter(metric => metric?.k && metric.k !== 'Out-of-Position Contribution')
      .filter(metric => {
        if (seen.has(metric.k)) return false;
        seen.add(metric.k);
        return true;
      });
  }, [playerRole, seasonStats, summaryStats]);
  const currentMatch = matchData[currentMatchIdx] || null;
  const matchPlayerCategory = (match, fallback = playerCategory) => normalizePlayerCategory(readFirst(
    match,
    ['player_category','playerCategory','match_category','matchCategory','player_level','playerLevel'],
    fallback
  ));
  const matchPlayerLevel = (match, fallback = playerLevel) => readFirst(
    match,
    ['player_level','playerLevel','level'],
    fallback
  );
  const matchAvailableMetricKeys = (match) => new Set(
    match?.availableMetricKeys ||
    match?.available_metric_keys ||
    []
  );
  const seasonStatKeys = useMemo(() => {
    return new Set(Object.keys(seasonStats || {}));
  }, [seasonStats]);
  const sortedMatchesForPrint = useMemo(() => [...matchData].sort((a,b) => new Date(b.date||b.match_date||0) - new Date(a.date||a.match_date||0)), [matchData]);
   const printMatchKey = (match, index) => `${matchId(match) || 'match'}::${index}`;
   const printSelectionEntries = useMemo(
     () => sortedMatchesForPrint.map((match, index) => ({ match, index, key: printMatchKey(match, index) })),
     [sortedMatchesForPrint]
   );
   const selectedMatchesForPrint = useMemo(
     () => printSelectionOrder
       .map(key => printSelectionEntries.find(entry => entry.key === key))
       .filter(Boolean)
       .map(entry => entry.match),
     [printSelectionOrder, printSelectionEntries]
   );
   useEffect(() => {
     const availableKeys = printSelectionEntries.map(entry => entry.key);
     setPrintSelectionOrder(previous => {
       if (previous.length === 0 && availableKeys.length > 0) return availableKeys;
       const retained = previous.filter(key => availableKeys.includes(key));
       const added = availableKeys.filter(key => !retained.includes(key) && !previous.includes(key));
       return [...retained, ...added];
     });
   }, [printSelectionEntries]);
  const seasonGoalBreakdown = seasonStats?.goal_breakdown || seasonStats?.goalBreakdown || (
    (seasonStats?.goals || seasonStats?.shot_goals || seasonStats?.header_goals || seasonStats?.penalty_goals) > 0
      ? { header:seasonStats.header_goals||seasonStats.goal_breakdown?.header||0, shot:seasonStats.shot_goals||seasonStats.goal_breakdown?.shot||0, penalty:seasonStats.penalty_goals||seasonStats.goal_breakdown?.penalty||0 }
      : null
  );

  const getAvgRatingBadge = () => {
    const r = summaryStats?.averageRating || summaryStats?.average_rating || seasonStats?.average_rating || seasonStats?.averageRating;
    if (!r) return null;
    const numericRating = toNumber(r);
    const v = formatScore(numericRating);
    if (numericRating >= 7) return { label:`Perf: ${v}/10`, bg:'#dcfce7', color:'#166534' };
    if (numericRating >= 5) return { label:`Perf: ${v}/10`, bg:'#fef9c3', color:'#854d0e' };
    return { label:`Perf: ${v}/10`, bg:'#fee2e2', color:'#991b1b' };
  };
  const getMatchPerfBadge = (score) => {
    if (!score) return null;
    const numericScore = toNumber(score);
    const v = formatScore(numericScore);
    if (numericScore >= 7) return { label:`Perf: ${v}/10`, bg:'#dcfce7', color:'#166534' };
    if (numericScore >= 5) return { label:`Perf: ${v}/10`, bg:'#fef9c3', color:'#854d0e' };
    return { label:`Perf: ${v}/10`, bg:'#fee2e2', color:'#991b1b' };
  };

  // ── HANDLERS ──
   const printSelectedPages = () => {
     if (statsSubTab === 'perMatch' && selectedMatchesForPrint.length === 0) {
       addToast('Select at least one match page to print.', 'warning', 3000);
       return;
     }
     window.print();
   };
   const printAllPages = () => {
     const allKeys = printSelectionEntries.map(entry => entry.key);
     setPrintSelectionOrder(allKeys);
     window.setTimeout(() => window.print(), 0);
   };
   const handlePrint = printSelectedPages;
   const togglePrintSelection = (key, checked) => {
     setPrintSelectionOrder(previous => checked
       ? [...previous.filter(value => value !== key), key]
       : previous.filter(value => value !== key));
   };
  const copyProfileLink = () => {
    const pid = player?.player_id || player?.user_id || '';
    if (!pid) { addToast('Player ID not available yet', 'error', 2500); return; }
    const profileUrl = `${window.location.origin}/players/${encodeURIComponent(pid)}`;
    copyText(profileUrl).then((ok) => addToast(ok ? 'Profile link copied! Share it so scouts can view your card.' : `Copy this link: ${profileUrl}`, ok ? 'success' : 'info', ok ? 3000 : 12000));
  };
  const handleSharePng = async () => {
    if (!currentMatch) { addToast('No match-day stats are available to share yet.', 'warning'); return; }
    try {
      const result = await shareMatchPng({ player, match: currentMatch, playerRole, playerPosition, playerCategory, fullName, photoUrl });
      addToast(result === 'shared' ? 'Match PNG opened in the share sheet.' : 'Match PNG saved. You can now post it to social media.', 'success', 4500);
    } catch (error) {
      if (error?.name !== 'AbortError') addToast(error?.message || 'Unable to create the match PNG.', 'error', 4500);
    }
  };
  const handleDownloadPng = async () => {
    if (!currentMatch) { addToast('No match-day stats are available to save yet.', 'warning'); return; }
    try {
      const file = await createMatchPngFile({ player, match: currentMatch, playerRole, playerPosition, playerCategory, fullName, photoUrl });
      downloadMatchPngFile(file);
      addToast('Match PNG saved to your device.', 'success', 3500);
    } catch (error) {
      addToast(error?.message || 'Unable to save the match PNG.', 'error', 4500);
    }
  };


  // ── LOADING ──
  if (authState === 'loading') return <EnejiLoader label="Loading stats…" />;
  if (authState === 'error') return <div class="loading-screen" style="padding:1.5rem;text-align:center;">
      <i class="fas fa-triangle-exclamation" style="font-size:2.5rem;color:#dc2626;"></i>
      <div style="color:#334155;font-weight:700;">Unable to load player statistics</div>
      <div style="color:#64748b;max-width:520px;">{loadError}</div>
      <button type="button" class="btn btn-primary" onClick={() => loadDashboardData()}><i class="fas fa-rotate-right"></i> Try Again</button>
    </div>;

  return <>

    
    

    
    <div class="stats-page-content" ref={rootRef} data-print-mode={statsSubTab === 'perMatch' ? 'detail' : 'summary'}>
      <div class="page-inner">

        
        <div class="action-btns no-print">
          <button class="action-btn btn-print" onClick={handlePrint}><i class="fas fa-print"></i> Print</button>
          <button class="action-btn btn-copy-link" onClick={copyProfileLink}><i class="fas fa-link"></i> Copy Link</button>
          <button class="action-btn btn-share" onClick={handleSharePng}><i class="fas fa-share-alt"></i> Share PNG</button>
          <button class="action-btn btn-copy-link" onClick={handleDownloadPng}><i class="fas fa-download"></i> Save PNG</button>
        </div>

        
        <div data-print-stats>

          
          <div class="print-profile-first" data-print-only>

            
            <div class="card" data-print-profile>
              <div class="card-title"><i class="fas fa-user"></i> Player Profile</div>
              <div class="print-header">
                <div class="print-header-top">
                  <div><div class="print-header-logo">EnejiStats</div><div class="print-header-tagline">Africa's Football Intelligence Platform</div></div>
                  <span class="print-header-confidential">CONFIDENTIAL</span>
                </div>
                <div class="print-header-player">{fullName} — {positionDisplay} — {player?.playing_category||'—'} — ID: {playerId}</div>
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
                    <span class={`profile-category-badge-photo category-badge ${catBadgeClass}`}>{player?.playing_category||player?.category||'—'}</span>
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
                      <span class="detail-value">{flagUrl?<img class="flag-img" src={flagUrl} alt={player?.nationality} />:''} {player?.nationality}</span>
                    </div>}
                    {player?.gender && <div class="detail-row"><span class="detail-label">Gender</span><span class="detail-value">{player.gender.charAt(0).toUpperCase()+player.gender.slice(1)}</span></div>}
                    {player?.height && <div class="detail-row"><span class="detail-label">Height</span><span class="detail-value">{player.height}cm</span></div>}
                    {player?.weight && <div class="detail-row"><span class="detail-label">Weight</span><span class="detail-value">{player.weight}kg</span></div>}
                    {positionDisplay && <div class="detail-row"><span class="detail-label">Position</span><span class="detail-value detail-value-raw">{positionDisplay}</span></div>}
                    {registeredPositions.category && <div class="detail-row"><span class="detail-label">Position Category</span><span class="detail-value">{registeredPositions.category}</span></div>}
                    {(player?.preferred_foot||player?.dominant_foot||player?.dominantFoot) && <div class="detail-row"><span class="detail-label">Preferred Foot</span><span class="detail-value">{player?.preferred_foot||player?.dominant_foot||player?.dominantFoot}</span></div>}
                    <div class="detail-row"><span class="detail-label">Current Club</span><span class="detail-value">{player?.current_club||player?.club||'Free Agent'}</span></div>
                    <div class="detail-row"><span class="detail-label">Current Agent</span><span class="detail-value">{activeContract?<>{activeContract.agent_name} {activeContract.is_verified?<span class="verified-tick" style="font-size:0.65rem;">✓</span>:''}</>:'Unrepresented'}</span></div>
                    {activeContract && <div class="detail-row"><span class="detail-label">Contract Expiry</span><span class="detail-value">{fmtDate(activeContract.end_date)}</span></div>}
                    {player?.phone && <div class="detail-row"><span class="detail-label">Phone</span><span class="detail-value">{player.phone}</span></div>}
                    {player?.whatsapp && <div class="detail-row"><span class="detail-label">WhatsApp</span><span class="detail-value">{player.whatsapp}</span></div>}
                    {player?.instagram && <div class="detail-row"><span class="detail-label">Instagram</span><span class="detail-value">{player.instagram}</span></div>}
                    {player?.twitter && <div class="detail-row"><span class="detail-label">Twitter / X</span><span class="detail-value">{player.twitter}</span></div>}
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
                      <div class="stat-ov-value" style="font-size:1.4rem;">{summaryStats?.averageRating?summaryStats.averageRating.toFixed(1)+'/10':'—'}</div>
                      <div class="stat-ov-label">Avg Rating</div>
                    </div>
                    {posSpecificStats.map(([icon,label,val]) => <div key={label} class="stat-overview-card">
                        <div style="color:var(--primary);font-size:1rem;margin-bottom:0.15rem;"><i class={'fas '+icon}></i></div>
                        <div class="stat-ov-value" style="font-size:1.4rem;">{val}</div>
                        <div class="stat-ov-label">{label}</div>
                      </div>)}
                  </div>

                  
                  <div class="contact-card">
                    <div class="contact-card-header">
                      <span><i class="fas fa-address-book"></i> Contact Information {contactCard?.type==='agent'?'(Via Agent)':contactCard?.type==='club'?'(Via Club)':'(Direct)'}</span>
                      <i class="fas fa-chevron-down"></i>
                    </div>
                    {contactCardOpen && <div class="contact-card-body">
                        {contactContextMsg && <div class="contact-context-msg"><i class="fas fa-info-circle"></i> {contactContextMsg}</div>}
                        <div class="contact-icons-row">
                          {(contactCard?.phone||player?.phone) && <a class="contact-icon-btn contact-phone" href={`tel:${contactCard?.phone||player?.phone}`} title="Call Phone"><i class="fas fa-phone"></i></a>}
                          {(contactCard?.whatsapp||player?.whatsapp) && <a class="contact-icon-btn contact-whatsapp" href={`https://wa.me/${(contactCard?.whatsapp||player?.whatsapp).replace(/\D/g,'')}?text=${encodeURIComponent('Hello '+fullName+', I am enquiring from EnejiStats regarding '+fullName+' (ID: '+playerId+', '+positionDisplay+'). My name is [Your Name] and I am contacting on behalf of [Your Organisation].')}`} target="_blank" title="WhatsApp"><i class="fab fa-whatsapp"></i></a>}
                          {(contactCard?.email||player?.email) && <a class="contact-icon-btn contact-email" href={`mailto:${contactCard?.email||player?.email}?subject=Enquiry%20regarding%20${encodeURIComponent(fullName)}%20(${playerId})`} title="Email"><i class="fas fa-envelope"></i></a>}
                        </div>
                      </div>}
                  </div>
                </div>
              </div>
            </div>

            
            <div class="card print-profile-bio" style="break-inside:avoid;">
              <div class="card-title"><i class="fas fa-user-tag"></i> Player Bio</div>
              {player?.bio ? <div class="bio-card"><p class="bio-text">{player.bio}</p></div> : <div class="empty-state"><i class="fas fa-pen"></i><div>No bio available yet</div></div>}
            </div>

            
            <div class="card print-profile-achievements" style="break-inside:avoid;">
              <div class="card-title" style="justify-content:space-between;">
                <span><i class="fas fa-trophy"></i> Achievements & Awards</span>
              </div>
              {achievements.length===0 ? <div class="empty-state"><i class="fas fa-medal"></i><div>No achievements recorded yet</div></div> : achievements.map(a => <div key={a._id||a.id} class="achievement-card">
                  <div class="achievement-icon"><i class={`fas ${a.icon||'fa-trophy'}`} style="color:white;"></i></div>
                  <div class="achievement-body">
                    <div class="achievement-title">{a.title}</div>
                    {a.category?<span class="achievement-badge">{a.category}</span>:''}
                    <div class="achievement-desc">{a.description}</div>
                    <div class="achievement-meta">
                      <span><i class="fas fa-calendar"></i> {fmtDate(a.date)}</span>
                      {a.organizer?<span><i class="fas fa-building"></i> {a.organizer}</span>:''}
                    </div>
                  </div>
                </div>)}
            </div>

          </div>

          
          <div class="sub-tabs no-print" style="max-width:620px;">
            <button class={`sub-tab-btn ${statsSubTab==='summary'?'active':''}`} onClick={()=>setStatsSubTab('summary')}>Season Summary</button>
            <button class={`sub-tab-btn ${statsSubTab==='perMatch'?'active':''}`} onClick={()=>setStatsSubTab('perMatch')}>Per-Match Stats</button>
            <button class={`sub-tab-btn ${statsSubTab==='history'?'active':''}`} onClick={()=>setStatsSubTab('history')}>Career History</button>
          </div>

          {statsSubTab === 'history' ? <CareerHistory history={careerHistory} playerName={fullName} /> : statsSubTab === 'summary' ? <div>
              
              <div class="matrix-grid">
                <MatrixCard
                   title={`${fullName} – SEASON STATS`}
                  performanceBadge={getAvgRatingBadge()}
                  stats={statsAvgMode ? (() => { const mp=summaryStats?.matchesPlayed||1; const s={}; Object.entries(seasonStats).forEach(([k,v])=>{s[k]=typeof v==='number'?+(v/mp).toFixed(2):v;}); return s; })() : seasonStats}
                  metricBreakdown={seasonMetricBreakdown}
                  filterCat={statsFilter}
                  goalBreakdown={seasonGoalBreakdown}
                  posGroup={playerRole}
                  playerCategory={playerCategory}
                   availableKeys={availableMetricKeys} />
                <div class="matrix-side">
                  <div class="mini-card key-performance-card">
                    <h4><i class="fas fa-chart-line"></i> KEY PERFORMANCE METRICS</h4>
                    <div class="key-performance-grid">
                      {keyPerformanceMetrics.map(metric => <div key={metric.k} class="key-performance-item">
                          <span class="key-performance-k">{metric.k}</span>
                          <span class="key-performance-v">{metric.v}</span>
                        </div>)}
                    </div>
                  </div>
                  <Heatmap matches={matchData} title="Season heatmap & actions" showMatch />
                </div>
              </div>
            </div> : <div>
              {matchData.length === 0
                ? <div class="card"><div class="empty-state"><i class="fas fa-futbol"></i><div>No per-match stats available yet</div></div></div>
                : <>
                   <div class="print-selection-panel no-print">
                     <div class="print-selection-head">
                       <span class="print-selection-title"><i class="fas fa-print"></i> Select detailed print pages</span>
                       <span class="print-selection-count">{selectedMatchesForPrint.length} of {printSelectionEntries.length} selected</span>
                     </div>
                     <div style="font-size:0.7rem;color:#64748b;margin-bottom:0.55rem;">
                       Clear the selection, then check pages in the order you want them printed.
                     </div>
                     <div class="print-selection-actions">
                       <button class="btn btn-primary btn-sm" onClick={printAllPages} disabled={printSelectionEntries.length===0}>
                         <i class="fas fa-print"></i> Print all pages
                       </button>
                       <button class="btn btn-outline btn-sm" onClick={()=>setPrintSelectionOrder([])} disabled={selectedMatchesForPrint.length===0}>
                         Clear selection
                       </button>
                       <button class="btn btn-outline btn-sm" onClick={printSelectedPages} disabled={selectedMatchesForPrint.length===0}>
                         Print selected
                       </button>
                     </div>
                     <div class="print-selection-list">
                       {printSelectionEntries.map(entry => <label key={entry.key} class="print-selection-item">
                           <input
                             type="checkbox"
                             checked={printSelectionOrder.includes(entry.key)}
                             onChange={event=>togglePrintSelection(entry.key, event.currentTarget.checked)} />
                           <span>
                             <span class="print-selection-page">Match {entry.index + 1}</span>
                             {matchTeamName(entry.match,'home')} {matchScore(entry.match,'home')} vs {matchScore(entry.match,'away')} {matchTeamName(entry.match,'away')}
                             <br />{fmtDate(matchDate(entry.match))}
                           </span>
                         </label>)}
                     </div>
                   </div>

                   <div class="match-navigator no-print">
                    <span class="nav-arrow" onClick={()=>setCurrentMatchIdx(i=>Math.max(0,i-1))}>◀</span>
                    <div class="nav-match-info">
                      <strong>Match {currentMatchIdx+1} of {matchData.length}</strong>
                      <small>{currentMatch?.competition||''} {fmtDate(currentMatch?.date||currentMatch?.match_date)}</small>
                    </div>
                    <span class="nav-arrow" onClick={()=>setCurrentMatchIdx(i=>Math.min(matchData.length-1,i+1))}>▶</span>
                  </div>

                  {currentMatch && <div class="conjoined-card print-match-card print-current-match">
                      <div class="match-hdr">
                        <div class="match-scoreline">
                          <div class="team-block"><div class="team-name">{matchTeamName(currentMatch,'home')}</div></div>
                          <div class="team-score">{matchScore(currentMatch,'home')}</div>
                          <div class="vs-text">VS</div>
                          <div class="team-score">{matchScore(currentMatch,'away')}</div>
                          <div class="team-block"><div class="team-name">{matchTeamName(currentMatch,'away')}</div></div>
                           {matchStatusLabel(currentMatch) ? <div class="full-time">{matchStatusLabel(currentMatch)}</div> : ''}
                        </div>
                        <div class="match-hdr-meta">
                          <span><i class="fas fa-calendar"></i> {fmtDate(matchDate(currentMatch))}</span>
                          {currentMatch.competition?<span><i class="fas fa-trophy"></i> {currentMatch.competition}</span>:''}
                             {hasDisplayValue(currentMatch.result) ? <span class={`result-badge ${getResultClass(currentMatch.result)}`}>{currentMatch.result}</span> : ''}
                           {hasDisplayValue(matchPlayerCategory(currentMatch, '')) ? <span><i class="fas fa-layer-group"></i> {matchPlayerCategory(currentMatch, '')}</span> : ''}
                           {hasDisplayValue(matchPlayerLevel(currentMatch, '')) ? <span><i class="fas fa-signal"></i> {matchPlayerLevel(currentMatch, '')}</span> : ''}
                          {(matchPosition(currentMatch) || matchMinutes(currentMatch) > 0) ? <span class="match-player-line">
                              {matchPosition(currentMatch)?<span class="match-position" title="Position started in, then any position moved to during the match"><i class="fas fa-tshirt"></i> {matchPosition(currentMatch)}</span>:''}
                              {matchMinutes(currentMatch) > 0 ? <span><i class="fas fa-clock"></i> {formatMinutesPlayed(currentMatch)}</span>:''}
                            </span> : ''}
                        </div>
                        {(venueName(currentMatch) || venueAddress(currentMatch)) && <div class="match-venue-line">
                            <i class="fas fa-location-dot"></i>
                            <span class="match-venue-copy"><strong>{venueName(currentMatch) || 'Venue'}</strong>{venueAddress(currentMatch) ? ` · ${venueAddress(currentMatch)}` : ''}</span>
                          </div>}
                      </div>
                      <div class="conjoined-body">
                        <div class="matrix-grid">
                          <MatrixCard
                            title="Match Performance"
                            performanceBadge={currentMatch.performance_score?getMatchPerfBadge(currentMatch.performance_score):null}
                            stats={currentMatch.stats||{}}
                            metricBreakdown={currentMatch.metricBreakdown || currentMatch.metric_breakdown || {}}
                            filterCat="all"
                            goalBreakdown={currentMatch.goal_breakdown||null}
                            posGroup={getRoleFromPosition(matchRolePosition(currentMatch))}
                             playerCategory={matchPlayerCategory(currentMatch)}
                             availableKeys={matchAvailableMetricKeys(currentMatch)} />
                          <div class="matrix-side">
                            <Heatmap matches={[currentMatch]} title="Match heatmap & actions" />
                          </div>
                        </div>
                      </div>
                    </div>}

                  
                  <div class="print-all-matches" style="display:none;">
                    {selectedMatchesForPrint.map((m, printIndex) => <section key={`${matchId(m)}-${printIndex}`} class="print-page" data-print-page={printIndex + 1}>
                      <div class="conjoined-card print-match-card" style="margin-bottom:1.5rem;">
                        <div class="match-hdr">
                          <div class="match-scoreline">
                            <div class="team-block"><div class="team-name">{matchTeamName(m,'home')}</div></div>
                            <div class="team-score">{matchScore(m,'home')}</div>
                            <div class="vs-text">VS</div>
                            <div class="team-score">{matchScore(m,'away')}</div>
                            <div class="team-block"><div class="team-name">{matchTeamName(m,'away')}</div></div>
                             {matchStatusLabel(m) ? <div class="full-time">{matchStatusLabel(m)}</div> : ''}
                          </div>
                          <div class="match-hdr-meta">
                            <span><i class="fas fa-calendar"></i> {fmtDate(matchDate(m))}</span>
                            {m.competition?<span><i class="fas fa-trophy"></i> {m.competition}</span>:''}
                             {hasDisplayValue(m.result) ? <span class={`result-badge ${getResultClass(m.result)}`}>{m.result}</span> : ''}
                              {hasDisplayValue(matchPlayerCategory(m, '')) ? <span><i class="fas fa-layer-group"></i> {matchPlayerCategory(m, '')}</span> : ''}
                              {hasDisplayValue(matchPlayerLevel(m, '')) ? <span><i class="fas fa-signal"></i> {matchPlayerLevel(m, '')}</span> : ''}
                            {(matchPosition(m) || matchMinutes(m) > 0) ? <span class="match-player-line">
                                {matchPosition(m)?<span class="match-position"><i class="fas fa-tshirt"></i> {matchPosition(m)}</span>:''}
                                {matchMinutes(m) > 0 ? <span><i class="fas fa-clock"></i> {formatMinutesPlayed(m)}</span>:''}
                              </span> : ''}
                          </div>
                          {(venueName(m) || venueAddress(m)) && <div class="match-venue-line">
                              <i class="fas fa-location-dot"></i>
                              <span class="match-venue-copy"><strong>{venueName(m) || 'Venue'}</strong>{venueAddress(m) ? ` · ${venueAddress(m)}` : ''}</span>
                            </div>}
                        </div>
                        <div class="conjoined-body">
                          <div class="matrix-grid">
                           <MatrixCard title="Match Performance" performanceBadge={m.performance_score?getMatchPerfBadge(m.performance_score):null} stats={m.stats||{}} metricBreakdown={m.metricBreakdown || m.metric_breakdown || {}} filterCat="all" goalBreakdown={m.goal_breakdown||null} posGroup={getRoleFromPosition(matchRolePosition(m))} playerCategory={matchPlayerCategory(m)} availableKeys={matchAvailableMetricKeys(m)} />
                            <div class="matrix-side">
                              <div class="mini-card">
                                <h4>Key Performance Metrics</h4>
                                <div class="kv-grid">
                                  <span class="kv-k">Performance Score</span>
                                   <span class="kv-v"><span class={`perf-score ${getPerfClass(m.performance_score||0)}`}>{formatScore(m.performance_score)}/10</span></span>
                                   {getMatchDerivedStats(getRoleFromPosition(matchRolePosition(m)), m.stats, m.performance_score).map(f => <>
                                    <span key={f.k} class="kv-k">{f.k}</span><span key={f.k+'v'} class="kv-v">{f.v}</span>
                                  </>)}
                                </div>
                              </div>
                              <Heatmap matches={[m]} title="Match heatmap & actions" />
                            </div>
                          </div>
                        </div>
                      </div>
                      </section>)}
                  </div>
                </>
              }
            </div>}

          <div class="print-footer">
            <div class="print-footer-brand">EnejiStats</div>
            <div class="print-footer-contacts">
              <span class="print-footer-contact"><i class="fas fa-mobile-screen-button"></i><span>+2348083940039</span></span>
              <span class="print-footer-contact"><i class="fas fa-phone"></i><span>+2347065556569</span></span>
              <span class="print-footer-contact"><i class="fas fa-envelope"></i><span>enejistats@gmail.com</span></span>
              <span class="print-footer-contact"><i class="fas fa-globe"></i><span>www.enejistats.com</span></span>
            </div>
            <div class="print-footer-disclaimer">Africa's Football Intelligence Platform · Generated {new Date().toLocaleDateString('en-GB')}</div>
          </div>

        </div>
      </div>
    </div>
  </>;
}

