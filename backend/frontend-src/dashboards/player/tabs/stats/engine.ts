// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/**
 * Stats engine — position- and category-aware statistics model shared with the stats tracker:
 * derived metrics, stat schema, tracker metric registry and match/venue field readers.
 * Every figure is computed from persisted counters; nothing is estimated.
 */

import { positionCategory } from '../../lib/positions';

// ── HELPERS ──
export const fmtDate = (d) => { if (!d) return '—'; try { return new Date(d).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' }); } catch { return d; } };
export const calcAge = (dob) => { if (!dob) return null; const diff = Date.now() - new Date(dob).getTime(); return Math.floor(diff / (365.25 * 24 * 3600 * 1000)); };
export const getFlagUrl = (nationality) => { if (!nationality) return null; const map = { Nigeria:'ng', Ghana:'gh', Kenya:'ke', Tanzania:'tz', 'South Africa':'za', Egypt:'eg', Senegal:'sn', 'Ivory Coast':'ci', Cameroon:'cm', Morocco:'ma', Ethiopia:'et', Uganda:'ug', Rwanda:'rw', Zambia:'zm', Zimbabwe:'zw', Tunisia:'tn', Algeria:'dz', Angola:'ao', Mozambique:'mz', Mali:'ml', 'Burkina Faso':'bf', Niger:'ne', Chad:'td', Sudan:'sd', Somalia:'so', Liberia:'lr', 'Sierra Leone':'sl', Guinea:'gn', Benin:'bj', Togo:'tg', Gabon:'ga', Congo:'cg', 'DR Congo':'cd', Namibia:'na', Botswana:'bw', Malawi:'mw' }; const code = map[nationality]; return code ? `https://flagcdn.com/24x18/${code}.png` : null; };
export const getPosGroup = (pos) => {
  if (!pos) return 'Outfield';
  // Codes, lineup slots and "LB (CM)" report text resolve through the catalogue first.
  const known = positionCategory(String(pos).split('(')[0]);
  if (known) return known;
  const p = String(pos).toUpperCase().trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (['GK','G','GOALKEEPER','GOAL KEEPER','GOALIE'].includes(p) || p.includes('KEEPER')) return 'Goalkeeper';
  if (['ST','CF','SS','LW','RW','CAM','F','FW','FORWARD','STRIKER','WINGER','WING'].includes(p) || p.includes('FORWARD') || p.includes('WINGER')) return 'Attacker';
  if (['CM','CDM','LM','RM','AM','MID','MIDFIELDER'].includes(p) || p.includes('MIDFIELD')) return 'Midfielder';
  if (['CB','LB','RB','LWB','RWB','D','DEFENDER','FULLBACK','FULL BACK'].includes(p) || p.includes('BACK') || p.includes('DEFEN')) return 'Defender';
  return 'Outfield';
};
export const getRoleFromPosition = (pos) => getPosGroup(pos);
export const CATEGORY_ALIASES = {
  pro: 'professional', professional: 'professional', professionals: 'professional',
  'semi pro': 'semi-professional', 'semi-pro': 'semi-professional',
  'semi professional': 'semi-professional', 'semi-professional': 'semi-professional',
  academy: 'academy', academies: 'academy', youth: 'academy',
  university: 'university', universities: 'university', varsity: 'university',
  other: 'others', others: 'others', local: 'others'
};
export const TRACKER_CATEGORY_POLICIES = {
  professional: { maxSubtypes: Infinity, sections: null },
  'semi-professional': { maxSubtypes: Infinity, sections: new Set(['attack','defence','discipline','goalkeeping']) },
  university: { maxSubtypes: 3, sections: new Set(['attack','defence','discipline','goalkeeping']) },
  academy: { maxSubtypes: 3, sections: new Set(['attack','defence','discipline','goalkeeping']) },
  others: { maxSubtypes: 3, sections: new Set(['attack','defence','discipline','goalkeeping']) }
};
export const normalizePlayerCategory = (value) => {
  const normalized = String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return CATEGORY_ALIASES[normalized] || 'others';
};
export const getCategoryPolicy = (value) => {
  const category = normalizePlayerCategory(value);
  const policy = TRACKER_CATEGORY_POLICIES[category] || TRACKER_CATEGORY_POLICIES.others;
  return {
    category,
    maxSubtypes: policy.maxSubtypes,
    sections: policy.sections,
    includeAdvanced: !policy.sections || policy.sections.has('advanced')
  };
};
export const toNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};
export const formatScore = (value) => toNumber(value).toFixed(1);
export const pct = (a, b) => { if (!b) return '—'; return ((toNumber(a)/toNumber(b))*100).toFixed(1) + '%'; };
export const getResultClass = (r) => { if (!r) return 'result-d'; const u = String(r).toUpperCase(); if (u==='W'||u==='WIN'||u==='WON') return 'result-w'; if (u==='L'||u==='LOSS'||u==='LOST') return 'result-l'; return 'result-d'; };
export const getPerfClass = (s) => toNumber(s) >= 7 ? 'ps-great' : toNumber(s) >= 5 ? 'ps-good' : 'ps-low';

export const readStat = (stats, keys) => {
  const source = stats && typeof stats === 'object' ? stats : {};
  for (const key of keys) {
    const value = source[key];
    if (value !== undefined && value !== null && value !== '') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return Object.values(value).reduce((sum, item) => sum + toNumber(item), 0);
      }
      return toNumber(value);
    }
  }
  return 0;
};
export const hasStat = (stats, keys) => {
  const source = stats && typeof stats === 'object' ? stats : {};
  return keys.some(key => {
    const value = source[key];
    return value !== undefined && value !== null && value !== '' &&
      (!value || typeof value !== 'object' || Object.keys(value).length > 0);
  });
};
export const sumStats = (stats, keys) => keys.reduce((total, key) => total + readStat(stats, [key]), 0);

/*
 * Derived metrics deliberately use only component fields.  A persisted
 * aggregate is used only as a compatibility fallback when the component
 * fields are not present in an older record.
 */
export const getDerivedMetricData = (stats) => {
  const s = stats || {};
  const shortCompleted = readStat(s, ['successful_short_passes','completed_short_passes','short_passes_completed']);
  const shortFailed = readStat(s, ['unsuccessful_short_passes','failed_short_passes','short_passes_failed']);
  const longCompleted = readStat(s, ['successful_long_passes','completed_long_passes','long_passes_completed']);
  const longFailed = readStat(s, ['unsuccessful_long_passes','failed_long_passes','long_passes_failed']);
  const distributionCompleted = readStat(s, ['successful_distributions','completed_distributions','distributions_completed']);
  const distributionFailed = readStat(s, ['unsuccessful_distributions','failed_distributions','distributions_failed']);
  const hasPassParts = hasStat(s, ['successful_short_passes','completed_short_passes','short_passes_completed','unsuccessful_short_passes','failed_short_passes','short_passes_failed','successful_long_passes','completed_long_passes','long_passes_completed','unsuccessful_long_passes','failed_long_passes','long_passes_failed']);
  const totalShortPasses = shortCompleted + shortFailed;
  const totalLongPasses = longCompleted + longFailed;
  // The attempts counter includes through balls, which are neither short nor long; the larger figure is the true total.
  const totalPasses = hasPassParts
    ? Math.max(totalShortPasses + totalLongPasses, readStat(s, ['passes_attempted','total_passes_attempted','pass_attempts']))
    : readStat(s, ['passes_attempted','total_passes_attempted','pass_attempts','passes','total_passes']);
  const completedPasses = hasPassParts
    ? Math.max(shortCompleted + longCompleted, readStat(s, ['passes_completed','completed_passes','successful_passes']))
    : readStat(s, ['passes_completed','completed_passes','successful_passes']);
  const totalDistribution = distributionCompleted + distributionFailed;
  const totalShots = readStat(s, ['shots_on_target']) + readStat(s, ['shots_off_target']) || readStat(s, ['shots','total_shots']);
  const shotsOnTarget = readStat(s, ['shots_on_target','on_target_shots']);
  const goals = readStat(s, ['goals','goals_scored']);
  const assists = readStat(s, ['assists','assists_total']);
  const tacklesWon = readStat(s, ['tackles_won','successful_tackles']);
  const tacklesLost = readStat(s, ['tackles_lost','unsuccessful_tackles']);
  const aerialWon = readStat(s, ['aerial_duels_won','successful_aerial_duels']);
  const aerialLost = readStat(s, ['aerial_duels_lost','unsuccessful_aerial_duels']);
  const dribblesWon = readStat(s, ['successful_dribbles','dribbles_successful']);
  const dribblesLost = readStat(s, ['unsuccessful_dribbles','dribbles_unsuccessful']);
  const crossesWon = readStat(s, ['successful_crosses','crosses_completed']);
  const crossesLost = readStat(s, ['unsuccessful_crosses','crosses_failed']);
  const saves = readStat(s, ['saves','shots_saved']);
  const goalsConceded = readStat(s, ['goals_conceded','conceded']);
  const cleanSheets = readStat(s, ['clean_sheets','cleanSheets']);
  const penaltySaves = readStat(s, ['penalty_saves','penalties_saved']);
  const punches = readStat(s, ['punches','claims_punched']);
  return {
    shortCompleted, shortFailed, longCompleted, longFailed, totalShortPasses, totalLongPasses,
    totalPasses, completedPasses, totalDistribution, distributionCompleted, distributionFailed,
    totalShots, shotsOnTarget, goals, assists, tacklesWon, tacklesLost, aerialWon, aerialLost,
    dribblesWon, dribblesLost, crossesWon, crossesLost, saves, goalsConceded, cleanSheets,
    penaltySaves, punches, hasPassParts,
    passCompletion: pct(completedPasses, totalPasses),
    shortPassCompletion: pct(shortCompleted, totalShortPasses),
    longPassCompletion: pct(longCompleted, totalLongPasses),
    shotAccuracy: pct(shotsOnTarget, totalShots),
    conversionRate: pct(goals, totalShots),
    tackleSuccess: pct(tacklesWon, tacklesWon + tacklesLost),
    aerialSuccess: pct(aerialWon, aerialWon + aerialLost),
    dribbleSuccess: pct(dribblesWon, dribblesWon + dribblesLost),
    crossCompletion: pct(crossesWon, crossesWon + crossesLost),
    savePercentage: pct(saves, saves + goalsConceded),
    distributionCompletion: pct(distributionCompleted, totalDistribution),
    shotsFaced: saves + goalsConceded,
    goalContributions: goals + assists,
  };
};

export const getExceptionalContribution = (posGroup, stats) => {
  const d = getDerivedMetricData(stats);
  const contributions = posGroup === 'Goalkeeper'
    ? [['Goals', d.goals], ['Assists', d.assists], ['Shots', d.totalShots], ['Dribbles', d.dribblesWon + d.dribblesLost]]
    : [['Saves', d.saves], ['Penalty saves', d.penaltySaves], ['Clean sheets', d.cleanSheets], ['Punches', d.punches]];
  const visible = contributions.filter(([, value]) => value > 0);
  return visible.length ? visible.map(([label, value]) => `${value} ${label.toLowerCase()}`).join(' · ') : null;
};

export const getDerivedMetrics = (posGroup, stats, perfScore) => {
  const d = getDerivedMetricData(stats);
  const metrics = [];
  const add = (k, v, available = true) => { if (available) metrics.push({ k, v }); };
  add('Performance Score', `${formatScore(perfScore)}/10`, perfScore !== null && perfScore !== undefined && perfScore !== '');
  if (posGroup === 'Goalkeeper') {
    // Distribution is the goalkeeper's passing: short passes, long passes and restarts together.
    add('Total Distribution', d.totalDistribution, d.totalDistribution > 0);
    add('Successful Distribution', d.distributionCompleted, d.totalDistribution > 0);
    add('Unsuccessful Distribution', d.distributionFailed, d.totalDistribution > 0);
    add('Distribution Completion', d.distributionCompletion, d.totalDistribution > 0);
    add('Shots Faced', d.shotsFaced, d.shotsFaced > 0);
    add('Save Percentage', d.savePercentage, d.shotsFaced > 0);
    add('Tackle Success', d.tackleSuccess, d.tacklesWon + d.tacklesLost > 0);
    add('Aerial Duel Success', d.aerialSuccess, d.aerialWon + d.aerialLost > 0);
  } else if (posGroup === 'Defender') {
    add('Total Short Passes', d.totalShortPasses, hasStat(stats, ['successful_short_passes','unsuccessful_short_passes']));
    add('Total Long Passes', d.totalLongPasses, hasStat(stats, ['successful_long_passes','unsuccessful_long_passes']));
    add('Total Passes', d.totalPasses, d.totalPasses > 0);
    add('Pass Completion Rate', d.passCompletion, d.totalPasses > 0);
    add('Tackle Success', d.tackleSuccess, d.tacklesWon + d.tacklesLost > 0);
    add('Aerial Duel Success', d.aerialSuccess, d.aerialWon + d.aerialLost > 0);
    add('Goal Contributions', d.goalContributions, d.goals + d.assists > 0);
  } else if (posGroup === 'Midfielder') {
    add('Total Short Passes', d.totalShortPasses, hasStat(stats, ['successful_short_passes','unsuccessful_short_passes']));
    add('Total Long Passes', d.totalLongPasses, hasStat(stats, ['successful_long_passes','unsuccessful_long_passes']));
    add('Total Passes', d.totalPasses, d.totalPasses > 0);
    add('Pass Completion Rate', d.passCompletion, d.totalPasses > 0);
    add('Total Shots', d.totalShots, d.totalShots > 0);
    add('Shot Accuracy', d.shotAccuracy, d.totalShots > 0);
    add('Conversion Rate', d.conversionRate, d.totalShots > 0);
    add('Dribble Success', d.dribbleSuccess, d.dribblesWon + d.dribblesLost > 0);
    add('Goal Contributions', d.goalContributions, d.goals + d.assists > 0);
  } else {
    add('Total Shots', d.totalShots, d.totalShots > 0);
    add('Shot Accuracy', d.shotAccuracy, d.totalShots > 0);
    add('Conversion Rate', d.conversionRate, d.totalShots > 0);
    add('Total Passes', d.totalPasses, d.totalPasses > 0);
    add('Pass Completion Rate', d.passCompletion, d.totalPasses > 0);
    add('Dribble Success', d.dribbleSuccess, d.dribblesWon + d.dribblesLost > 0);
    add('Goal Contributions', d.goalContributions, d.goals + d.assists > 0);
  }
  const exceptional = getExceptionalContribution(posGroup, stats);
  add('Out-of-Position Contribution', exceptional, !!exceptional);
  return metrics;
};

export const getPosSpecificProfileStats = (posGroup, seasonStats, summaryStats, playerCategory = 'professional') => {
  const mergedStats = { ...(summaryStats || {}), ...(seasonStats || {}) };
  const preferredKeys = posGroup === 'Goalkeeper'
    ? ['saves','shots_faced','claims','punches','distribution','interceptions','clearances']
    : posGroup === 'Defender'
      ? ['tackles','duels','interceptions','clearances','recoveries','blocks','passes','aerial_duels_won']
      : posGroup === 'Midfielder'
        ? ['passes','key_passes','assists','goals','dribbles','carries','shots']
        : ['goals','assists','shots','key_passes','dribbles','passes','carries'];
  const icons = {
    saves:'fa-hands', shots_faced:'fa-crosshairs', goals_conceded:'fa-shield-halved',
    clean_sheets:'fa-list-check', passes:'fa-arrow-right-arrow-left',
    successful_short_passes:'fa-arrow-right-arrow-left', tackles:'fa-shield', duels:'fa-arrows-up-down',
    interceptions:'fa-ban', clearances:'fa-arrow-up', recoveries:'fa-rotate',
    blocks:'fa-stop', aerial_duels_won:'fa-arrows-up-down', key_passes:'fa-key',
    progressive_passes:'fa-forward', assists:'fa-handshake', goals:'fa-futbol',
    shots:'fa-crosshairs', shots_on_target:'fa-bullseye', dribbles:'fa-person-running',
    carries:'fa-road',
    punches:'fa-hand', claims:'fa-hand'
  };
  const labels = {
    saves:'Saves', shots_faced:'Shots Faced', goals_conceded:'Goals Conceded',
    clean_sheets:'Clean Sheets', passes:'Passes',
    successful_short_passes:'Short Passes Completed', tackles:'Tackles', duels:'Duels',
    interceptions:'Interceptions', clearances:'Clearances', recoveries:'Recoveries',
    blocks:'Blocks', aerial_duels_won:'Aerial Duels Won', key_passes:'Key Passes',
    progressive_passes:'Progressive Passes', assists:'Assists', goals:'Goals',
    shots:'Shots', shots_on_target:'Shots On Target', dribbles:'Dribbles', carries:'Carries',
    punches:'Punches', claims:'Claims'
  };
  const candidates = preferredKeys
    .filter(key => !['progressive_passes','progressive_carries','final_third_entries','penalty_area_entries'].includes(key)
      || getCategoryPolicy(playerCategory).includeAdvanced)
    .map(key => {
      if (!trackerMetricHasData(mergedStats, key)) return null;
      return [icons[key] || 'fa-chart-simple', labels[key] || key, getTrackerMetricValue(mergedStats, key)];
    })
    .filter(Boolean);
  const derived = getDerivedMetricData(mergedStats);
  if (derived.totalPasses > 0 && !candidates.some(([, label]) => label === 'Pass Completion')) {
    candidates.push(['fa-percent', 'Pass Completion', derived.passCompletion]);
  }
  return candidates.slice(0, 3);
};

export const getPosSeasonSummaryFields = (posGroup, seasonStats, summaryStats) => {
  const base = [{ k:'Matches Played', v: summaryStats.matchesPlayed||0 },{ k:'Matches Started', v: summaryStats.matchesStarted||0 },{ k:'Min Played', v: (seasonStats.minutes_played_total||seasonStats.minutes_played||0)+"'" },{ k:'Avg Rating', v: summaryStats.averageRating != null ? formatScore(summaryStats.averageRating)+'/10' : '—' }];
  let extra = [];
  if (posGroup === 'Goalkeeper')   extra = [{ k:'Saves', v: seasonStats.saves||0 },{ k:'Clean Sheets', v: seasonStats.clean_sheets||0 },{ k:'Goals Conceded', v: seasonStats.goals_conceded||0 }];
  else if (posGroup === 'Defender') extra = [{ k:'Tackles Won', v: seasonStats.tackles_won||0 },{ k:'Interceptions', v: seasonStats.interceptions||0 },{ k:'Aerial Duels Won', v: seasonStats.aerial_duels_won||0 }];
  else if (posGroup === 'Midfielder') extra = [{ k:'Goals', v: seasonStats.goals||0 },{ k:'Assists', v: seasonStats.assists||0 },{ k:'Pass Acc.', v: seasonStats.passes_attempted&&seasonStats.passes_completed ? pct(seasonStats.passes_completed,seasonStats.passes_attempted) : (summaryStats.passCompletion||'—') }];
  else extra = [{ k:'Goals', v: seasonStats.goals||0 },{ k:'Assists', v: seasonStats.assists||0 },{ k:'Shots On Target', v: seasonStats.shots_on_target||0 }];
  return [...base, ...extra];
};

export const getMatchDerivedStats = (posGroup, matchStats, perfScore) => getDerivedMetrics(posGroup, matchStats, perfScore);

// ── POSITION-AWARE STAT_SCHEMA ──
// Categories are ordered for the player's primary position. Optional
// out-of-position categories stay hidden until a persisted field has data.
export const field = (key, label, aliases = []) => ({ key, label, aliases: [key, ...aliases] });
export const ATTACK_CATEGORY = { id:"attack", title:"ATTACK", fields:[
  field("goals","Goals",["goals_scored"]), field("assists","Assists"),
  field("shots","Shots",["total_shots"]),
  field("shots_on_target","Shots On Target",["on_target_shots","shots"]),
  field("shots_off_target","Shots Off Target",["off_target_shots","shots"]),
  field("shots_blocked","Blocked Shots",["blocked_shots"]),
  field("free_kick_goals","Free-kick Goals",["freeKickGoals"]),
  field("penalty_goals","Penalty Goals",["penaltyGoals"]),
  field("successful_dribbles","Succ. Dribbles",["dribbles_successful","dribbles"]),
  field("unsuccessful_dribbles","Unsucc. Dribbles",["dribbles_unsuccessful","dribbles"]),
  field("successful_crosses","Succ. Crosses",["crosses_completed","crosses"]),
  field("unsuccessful_crosses","Unsucc. Crosses",["crosses_failed","crosses"]),
  field("progressive_dribbles","Progressive Dribbles",["progressiveDribbles"]),
  field("key_passes","Key Passes",["keyPasses"]), field("carries","Carries"),
  field("big_chances","Big Chances",["bigChances"])
]};
export const TEAM_PLAY_CATEGORY = { id:"teamPlay", title:"TEAM PLAY", fields:[
  field("successful_short_passes","Succ. Short Pass",["short_passes_completed","passes"]),
  field("unsuccessful_short_passes","Unsucc. Short Pass",["short_passes_failed","passes"]),
  field("successful_long_passes","Succ. Long Pass",["long_passes_completed","longpass"]),
  field("unsuccessful_long_passes","Unsucc. Long Pass",["long_passes_failed","longpass"]),
  field("passes_completed","Passes Completed",["completed_passes","successful_passes"]),
  field("passes_attempted","Passes Attempted",["total_passes_attempted","pass_attempts"]),
  {key:"passes",label:"Total Passes",isSum:true,components:["successful_short_passes","unsuccessful_short_passes","successful_long_passes","unsuccessful_long_passes"]},
  field("through_ball_passes","Through-ball Passes",["through_balls"]),
  field("switch_passes","Switch Passes",["cross_field_switches"]),
  field("final_third_passes","Final-third Passes",["passes_into_final_third"]),
  field("penalty_area_passes","Penalty-area Passes",["passes_into_penalty_area"]),
  field("set_piece_passes","Set-piece Passes",["set_piece_passes_completed"]),
  field("progressive_passes","Progressive Passes",["advancedProgressivePasses"]),
  field("progressive_carries","Progressive Carries",["advancedProgressiveCarries"]),
  field("final_third_entries","Final-third Entries",["finalThirdEntries"]),
  field("penalty_area_entries","Penalty-area Entries",["penaltyAreaEntries"]),
  field("dispossessed","Dispossessed",["possession_losses"])
]};
export const GOALKEEPING_CATEGORY = { id:"goalkeeping", title:"GOALKEEPING", fields:[
  field("saves","Saves",["shots_saved"]), field("shots_faced","Shots Faced"),
  field("goals_conceded","Goals Conceded",["conceded"]), field("penalty_saves","Penalty Saves",["penalties_saved"]),
  field("punches","Punches",["claims_punched"]), field("claims","Claims"),
  field("successful_distributions","Succ. Distribution",["distribution_successful"]),
  field("unsuccessful_distributions","Unsucc. Distribution",["distribution_failed"]),
  {key:"distribution",label:"Total Distribution",isSum:true,components:["successful_distributions","unsuccessful_distributions"]},
  field("clean_sheets","Clean Sheets",["cleanSheets"]),
  field("defensive_errors","Defensive Errors",["defensiveErrors"])
]};
export const DEFENCE_CATEGORY = { id:"defence", title:"DEFENCE", fields:[
  field("tackles_won","Tackles Won",["successful_tackles","tackles"]), field("tackles_lost","Tackles Lost",["unsuccessful_tackles","tackles"]),
  field("interceptions","Interceptions"), field("clearances","Clearances"),
  field("aerial_duels_won","Aerial Duels Won",["successful_aerial_duels"]),
  field("aerial_duels_lost","Aerial Duels Lost",["unsuccessful_aerial_duels"]),
  field("duels_won","Duels Won",["successful_duels"]),
  field("duels_lost","Duels Lost",["unsuccessful_duels"]),
  field("recoveries","Recoveries"), field("blocks","Blocks"),
  field("fouls_won","Fouls Won",["foulsWon"]),
  field("fouls_committed","Fouls Committed",["fouls","fouls_given"])
]};
export const DISCIPLINE_CATEGORY = { id:"discipline", title:"DISCIPLINE", fields:[
  field("yellow_cards","Yellow Cards",["yellowCards"]), field("red_cards","Red Cards",["redCards"]),
  field("cards","Cards"), field("offsides","Offsides"),
  field("substitution","Substitution",["substitutions"])
]};
export const ADVANCED_CATEGORY = { id:"advanced", title:"ADVANCED", fields:[
  field("big_chances_created","Big Chances Created",["big_chances","created_big_chances"]),
  field("big_chances_missed","Big Chances Missed",["missed_big_chances"]),
  field("pressure_actions","Pressure Actions",["pressureActions"]),
  field("successful_pressure_actions","Succ. Pressure Actions",["pressure_actions_successful","successful_pressure"]),
  field("unsuccessful_pressure_actions","Unsucc. Pressure Actions",["pressure_actions_unsuccessful","unsuccessful_pressure"]),
  field("possession_losses","Possession Losses",["dispossessed"])
]};
export const OUTFIELD_STAT_SCHEMA = [
  ATTACK_CATEGORY, TEAM_PLAY_CATEGORY, DEFENCE_CATEGORY, DISCIPLINE_CATEGORY, ADVANCED_CATEGORY
];
export const GOALKEEPER_STAT_SCHEMA = [
  GOALKEEPING_CATEGORY, DEFENCE_CATEGORY, ATTACK_CATEGORY, DISCIPLINE_CATEGORY, ADVANCED_CATEGORY
];
export const POSITION_CATEGORY_ORDER = {
  Goalkeeper: ['goalkeeping','defence','attack','discipline','advanced'],
  Defender: ['defence','teamPlay','attack','discipline','advanced'],
  Midfielder: ['teamPlay','attack','defence','discipline','advanced'],
  Attacker: ['attack','teamPlay','defence','discipline','advanced'],
  Outfield: ['teamPlay','attack','defence','discipline','advanced']
};
export const CATEGORY_LIBRARY = {
  attack: ATTACK_CATEGORY, teamPlay: TEAM_PLAY_CATEGORY, defence: DEFENCE_CATEGORY,
  goalkeeping: GOALKEEPING_CATEGORY, discipline: DISCIPLINE_CATEGORY, advanced: ADVANCED_CATEGORY
};

/*
 * Read-side registry copied from the stats tracker.  The tracker stores
 * atomic events and canonical persisted counters; the dashboard must use
 * the same metric names and the same position/category gates when deciding
 * which fields are visible.
 */
export const TRACKER_STATS_SECTIONS = [
  { id:'attack', title:'ATTACK', metrics:[
    { key:'goals', label:'Goals' }, { key:'shots', label:'Shots' },
    { key:'assists', label:'Assists' }, { key:'key_passes', label:'Key Passes' },
    { key:'crosses', label:'Crosses' }, { key:'passes', label:'Passes' },
    { key:'dribbles', label:'Dribbles' }, { key:'carries', label:'Carries' },
    { key:'big_chances', label:'Big Chances' }
  ]},
  { id:'defence', title:'DEFENCE', metrics:[
    { key:'tackles', label:'Tackles' }, { key:'duels', label:'Duels' },
    { key:'recoveries', label:'Recoveries' }, { key:'interceptions', label:'Interceptions' },
    { key:'clearances', label:'Clearances' }, { key:'blocks', label:'Blocks' },
    { key:'fouls_won', label:'Fouls Won' }, { key:'fouls_committed', label:'Fouls Committed' },
    { key:'defensive_errors', label:'Defensive Errors' }
  ]},
  { id:'discipline', title:'DISCIPLINE', metrics:[
    { key:'cards', label:'Cards' }, { key:'offsides', label:'Offsides' },
    { key:'substitutions', label:'Substitution' }
  ]},
  { id:'advanced', title:'ADVANCED', metrics:[
    { key:'pressure_actions', label:'Pressure Actions' },
    { key:'possession_losses', label:'Possession Losses' }
  ]},
  { id:'goalkeeping', title:'GOALKEEPING', metrics:[
    { key:'saves', label:'Saves' }, { key:'shots_faced', label:'Shots Faced' },
    { key:'claims', label:'Claims' }, { key:'punches', label:'Punches' },
    { key:'distribution', label:'Distribution' }
  ]}
];
export const TRACKER_GOALKEEPER_ONLY = new Set(['saves','shots_faced','claims','punches','distribution']);
// A goalkeeper has no Passes field: every pass they play (short, long or a restart) is counted under Distribution.
export const TRACKER_GOALKEEPER_AVAILABLE = new Set([
  'dribbles','duels','interceptions','clearances','fouls_won','fouls_committed'
]);
export const TRACKER_OUTFIELD_METRICS = new Set(
  TRACKER_STATS_SECTIONS.flatMap(section => section.metrics)
    .map(metric => metric.key)
    .filter(key => !TRACKER_GOALKEEPER_ONLY.has(key))
);
export const TRACKER_GOALKEEPER_METRICS = new Set([
  ...TRACKER_GOALKEEPER_ONLY,
  ...TRACKER_GOALKEEPER_AVAILABLE
]);

export const getTrackerMetricValue = (stats, metricKey) => {
  const source = stats && typeof stats === 'object' ? stats : {};
  const value = (...keys) => {
    for (const key of keys) {
      if (source[key] !== undefined && source[key] !== null && source[key] !== '') {
        return readStat(source, [key]);
      }
    }
    return 0;
  };
  const sum = (...keys) => keys.reduce((total, key) => total + value(key), 0);
  switch (metricKey) {
    case 'shots': return value('shots') || sum('shots_on_target','shots_off_target','shots_blocked');
    // Every pass is one attempt: the attempts counter (it includes through balls) or the short and long passes, never both.
    case 'passes': return value('passes') || Math.max(value('passes_attempted'),
      sum('successful_short_passes','unsuccessful_short_passes','successful_long_passes','unsuccessful_long_passes'));
    case 'crosses': return value('crosses') || sum('successful_crosses','unsuccessful_crosses');
    case 'dribbles': return value('dribbles') || sum('successful_dribbles','unsuccessful_dribbles');
    case 'tackles': return value('tackles') || sum('tackles_won','tackles_lost');
    // Aerial duels are already inside the won and lost totals.
    case 'duels': return value('duels') || Math.max(sum('duels_won','duels_lost'), sum('aerial_duels_won','aerial_duels_lost'));
    case 'cards': return value('cards') || sum('yellow_cards','red_cards');
    case 'substitutions': return value('substitutions','substitution');
    case 'big_chances': return value('big_chances') || sum('big_chances_created','big_chances_missed');
    case 'distribution': return value('distribution') || sum('successful_distributions','unsuccessful_distributions');
    case 'shots_faced': return value('shots_faced') || sum('shots_on_target_faced','goals_conceded');
    case 'possession_losses': return value('possession_losses','dispossessed');
    default: return value(metricKey);
  }
};
export const trackerMetricHasData = (stats, metricKey, availableKeys = null) => {
  const available = availableKeys && availableKeys.has(metricKey);
  return Boolean(available || getTrackerMetricValue(stats, metricKey) > 0);
};

export const fieldByKey = (key) => Object.values(CATEGORY_LIBRARY)
  .flatMap(category => category.fields)
  .find(item => item.key === key) || null;
export const ZERO_VISIBLE_STAT_KEYS = new Set(['clean_sheets','goals_conceded']);
export const statFieldHasData = (stats, field, availableKeys = null) => {
  if (!field) return false;
  const keys = field.aliases || [field.key];
  const hasKey = key => hasStat(stats, [key]) || Boolean(availableKeys && availableKeys.has(key));
  const represented = field.isSum
    ? (field.components || []).some(component => hasKey(component))
    : keys.some(hasKey);
  if (!represented) return false;
  return getStatValue(stats, field) > 0 || ZERO_VISIBLE_STAT_KEYS.has(field.key);
};
export const categoryHasData = (stats, category, availableKeys = null) => category.fields.some(field => {
  return statFieldHasData(stats, field, availableKeys);
});
export const getStatSchema = (posGroup, stats = {}, availableKeys = null, playerCategory = 'professional') => {
  const order = POSITION_CATEGORY_ORDER[posGroup] || POSITION_CATEGORY_ORDER.Outfield;
  const policy = getCategoryPolicy(playerCategory);
  const supportedMetrics = posGroup === 'Goalkeeper'
    ? TRACKER_GOALKEEPER_METRICS
    : TRACKER_OUTFIELD_METRICS;
  return order
    .map(id => TRACKER_STATS_SECTIONS.find(category => category.id === id))
    .filter(Boolean)
    .filter(category => !policy.sections || policy.sections.has(category.id))
    .map(category => ({
      ...category,
      fields: category.metrics
        .filter(metric => supportedMetrics.has(metric.key))
        .filter(metric => trackerMetricHasData(stats, metric.key, availableKeys))
        .map(metric => ({ ...metric, metricKey: metric.key }))
    }))
    .filter(category => category.fields.length > 0);
};
export const getStatValue = (stats, f) => {
  if (!stats) return 0;
  const valueFor = (key, field) => {
    const raw = stats[key];
    if (raw && typeof raw === 'object') {
      const entries = Object.entries(raw);
      const target = String(field?.key || '').toLowerCase();
      const part = target.includes('short') ? 'short' : target.includes('long') ? 'long'
        : target.includes('distribution') ? null : target.includes('dribble') ? '' : target.includes('cross') ? ''
        : target.includes('tackle') ? '' : target.includes('shots_on_target') ? 'success'
        : target.includes('shots_off_target') ? 'fail' : null;
      const wantFailure = /unsuccessful|lost|off_target|failed/.test(target);
      const selected = entries.filter(([name]) => {
        const n = name.toLowerCase();
        if (part === 'short' || part === 'long') return n.includes(part) && (wantFailure ? /fail|unsuccess|lost/.test(n) : /success|complete|won/.test(n));
        if (target.includes('shots_on_target') || target.includes('shots_off_target')) return wantFailure ? /fail|off/.test(n) : /success|on|target/.test(n);
        if (target.includes('distribution')) return wantFailure ? /fail|unsuccess|lost/.test(n) : /success|complete|won/.test(n);
        if (/successful_|tackles_won|dribbles|crosses/.test(target)) return wantFailure ? /fail|unsuccess|lost/.test(n) : /success|complete|won/.test(n);
        return true;
      });
      return (selected.length ? selected : entries).reduce((sum, [, value]) => sum + toNumber(value), 0);
    }
    return toNumber(raw);
  };
  if (f.isSum && stats[f.key] !== undefined && stats[f.key] !== null && stats[f.key] !== '') return valueFor(f.key, f);
  if (f.isSum) return (f.components || []).reduce((a, c) => a + valueFor(c, f), 0);
  const keys = f.aliases || [f.key];
  for (const key of keys) if (stats[key] !== undefined && stats[key] !== null && stats[key] !== '') return valueFor(key, f);
  return 0;
};

export const readFirst = (source, keys, fallback = '') => {
  const value = source && typeof source === 'object' ? keys.reduce((found, key) => found !== undefined && found !== null && found !== '' ? found : source[key], undefined) : undefined;
  return value === undefined || value === null || value === '' ? fallback : value;
};
export const matchId = (match) => String(readFirst(match, ['_id','match_id','matchId','id'], ''));
export const matchDate = (match) => readFirst(match, ['date','match_date','matchDate'], '');
export const teamName = (value) => {
  if (value && typeof value === 'object') {
    return String(readFirst(value, ['name','team_name','teamName','club_name','clubName'], '') || '').trim();
  }
  const text = String(value ?? '').trim();
  return /^(null|undefined|none|n\/a|—)$/i.test(text) ? '' : text;
};
export const matchTeamName = (match, side) => {
  const nested = match?.match && typeof match.match === 'object' ? match.match : {};
  const teams = match?.teams && typeof match.teams === 'object' ? match.teams : {};
  const keys = side === 'home'
    ? ['home_team_name','homeTeamName','home_team','homeTeam','home_club_name','homeClubName','homeClub','home_club']
    : ['away_team_name','awayTeamName','away_team','awayTeam','away_club_name','awayClubName','awayClub','away_club'];
  const nestedKeys = side === 'home'
    ? ['home_team_name','homeTeamName','home_team','homeTeam','homeClub','home_club']
    : ['away_team_name','awayTeamName','away_team','awayTeam','awayClub','away_club'];
  const teamKeys = side === 'home'
    ? ['home','home_team','homeTeam','home_club','homeClub']
    : ['away','away_team','awayTeam','away_club','awayClub'];
  const asName = value => teamName(value && typeof value === 'object'
    ? readFirst(value, ['name','team_name','teamName','club_name','clubName'], '')
    : value);
  return asName(readFirst(match, keys, ''))
    || asName(readFirst(teams, teamKeys, ''))
    || asName(readFirst(nested, nestedKeys, ''))
    || '—';
};
export const matchScore = (match, side) => {
  const nested = match?.match && typeof match.match === 'object' ? match.match : {};
  const score = match?.score && typeof match.score === 'object' ? match.score : {};
  const nestedScore = nested?.score && typeof nested.score === 'object' ? nested.score : {};
  const rawScore = readFirst(match, ['score'], null);
  const scoreParts = typeof rawScore === 'string' ? rawScore.match(/(-?\d+)\s*[-:]\s*(-?\d+)/) : null;
  const directKeys = side === 'home'
    ? ['home_score','homeScore','home_goals','homeGoals','scoreA']
    : ['away_score','awayScore','away_goals','awayGoals','scoreB'];
  const scoreKeys = side === 'home'
    ? ['home','home_score','homeScore']
    : ['away','away_score','awayScore'];
  const raw = readFirst(match, directKeys,
    readFirst(score, scoreKeys,
      readFirst(nested, directKeys,
        readFirst(nestedScore, scoreKeys, scoreParts ? scoreParts[side === 'home' ? 1 : 2] : null))));
  return raw === null || raw === undefined || raw === '' || /^(null|undefined|none|n\/a|—|-)$/i.test(String(raw).trim()) ? '—' : raw;
};
export const matchStatusLabel = (match) => {
  const status = String(readFirst(match, ['status','match_status','matchStatus'], '') || '').trim().toLowerCase();
  if (['completed','complete','finished','full_time','full-time'].includes(status)) return 'FULL TIME';
  if (['live','in_progress','in-progress'].includes(status)) return 'LIVE';
  if (['scheduled','upcoming','pending'].includes(status)) return 'UPCOMING';
  return '';
};
export const namedAgentName = (contract) => {
  const raw = contract && typeof contract === 'object'
    ? readFirst(contract, ['agent_name','agentName','representative_name','representativeName'], '')
      || (contract.agent && typeof contract.agent === 'object' ? readFirst(contract.agent, ['name','full_name','fullName'], '') : contract.agent)
    : '';
  const name = String(raw || '').trim();
  return name && !/^(unattached|unrepresented|no agent|none|null|n\/a|—)$/i.test(name) ? name : '';
};
export const contractHasNamedAgent = (contract) => !!namedAgentName(contract);
export const hasDisplayValue = (value) => value !== null && value !== undefined && String(value).trim() !== '' && !/^(null|undefined|none|n\/a|—)$/i.test(String(value).trim());
export const venueName = (match) => {
  const rawVenue = match?.venue;
  const venue = rawVenue && typeof rawVenue === 'object' ? rawVenue : {};
  const direct = readFirst(match, ['venueStadium','stadium','venue_name','venueName','stadium_name','stadiumName'], '');
  return String(direct || readFirst(venue, ['name','venue_name','venueName','stadium','venue'], '') || (typeof rawVenue === 'string' ? rawVenue : '')).trim();
};
export const venueAddress = (match) => {
  const venue = match?.venue && typeof match.venue === 'object' ? match.venue : {};
  const complete = readFirst(match, ['venue_full_address','venueFullAddress'], '');
  if (complete) return String(complete);
  const parts = [
    readFirst(match, ['venueAddress','stadiumAddress','venue_address','stadium_address','address'], readFirst(venue, ['address','street'], '')),
    readFirst(match, ['venueLGA','venue_lga','lga','local_government_area'], readFirst(venue, ['lga','local_government_area'], '')),
    readFirst(match, ['city','venueCity','venue_city'], readFirst(venue, ['city'], '')),
    readFirst(match, ['venueProvince','venue_province','province'], readFirst(venue, ['province'], '')),
    readFirst(match, ['venueCounty','venue_county','county'], readFirst(venue, ['county'], '')),
    readFirst(match, ['venueState','venue_state','state'], readFirst(venue, ['state'], '')),
    readFirst(match, ['venueCountry','venue_country','country'], readFirst(venue, ['country'], ''))
  ].map(value => String(value || '').trim()).filter(Boolean);
  return [...new Set(parts)].join(', ');
};
export const matchMinutes = (match) => {
  const participation = readFirst(match, ['participation_seconds_by_period','participationSecondsByPeriod'], null);
  if (Array.isArray(participation)) {
    const totalSeconds = participation.reduce((sum, value) => {
      const seconds = Number(value);
      return sum + (Number.isFinite(seconds) && seconds >= 0 ? seconds : 0);
    }, 0);
    return Math.round(totalSeconds / 60);
  }
  const explicit = readFirst(match, [
    'minutes_played','minutesPlayed','minutes','minutes_on_pitch',
    'minutesOnPitch','playing_minutes','playingMinutes',
    'duration_minutes','durationMinutes'
  ], null);
  if (explicit !== null && explicit !== undefined && explicit !== '') {
    const number = Number(explicit);
    return Number.isFinite(number) && number >= 0 ? Math.round(number) : 0;
  }
  const sources = [
    match?.events, match?.stat_events, match?.statEvents,
    match?.action_timeline, match?.actionTimeline,
    match?.heatmap_data, match?.heatmapData
  ];
  const observed = sources.flatMap(value => Array.isArray(value) ? value : [])
    .map(event => {
      const seconds = Number(readFirst(event, ['elapsed_seconds','elapsedSeconds','elapsed','match_seconds','matchSeconds'], NaN));
      if (Number.isFinite(seconds) && seconds >= 0) {
        const period = Number(readFirst(event, ['period','half'], 1));
        return seconds / 60 + (period === 2 && seconds < 2700 ? 45 : 0);
      }
      const minute = readFirst(event, ['minute','match_minute','matchMinute','minute_played','minutePlayed','clock'], null);
      if (typeof minute === 'number' && Number.isFinite(minute)) return Math.max(0, minute);
      const matchClock = String(minute || '').match(/(?:(\d+)\s*[Hh]\s*)?(\d+)(?::(\d{1,2}))?/);
      return matchClock ? Number(matchClock[1] || 0) * 60 + Number(matchClock[2] || 0) + Number(matchClock[3] || 0) / 60 : 0;
    });
  return Math.round(Math.max(0, ...observed));
};
export const formatMinutesPlayed = (match) => {
  const minutes = matchMinutes(match);
  return minutes > 0 ? `${minutes}'` : '';
};
