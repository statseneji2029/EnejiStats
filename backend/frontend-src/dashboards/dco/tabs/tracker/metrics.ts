/**
 * Tracker metric registries.
 *
 * A goalkeeper has no Passes button: every pass a goalkeeper plays (short, long or a restart) is a
 * Distribution, so it is counted once and in one place.
 *
 * CLUB_SECTIONS mirrors _CLUB_TRACKER_FIELD_REGISTRY and PLAYER_SECTIONS mirrors _METRIC_REGISTRY in
 * backend/app/stats_tracker_routes.py: a key, type or outcome that is not listed there is rejected
 * by the submit route, so nothing here may be renamed without changing the server.
 */
export type Choice = [key: string, label: string];
export interface Metric {
  key: string; label: string; icon: string; types: Choice[]; outcomes?: Choice[];
  /** Shorter name for the compact metric buttons. */
  short?: string;
  /** Player tracker only. */
  outfieldOnly?: boolean; goalkeeperOnly?: boolean; goalkeeperAvailable?: boolean;
  /** For "substitutions" on the player tracker: reasons shown after choosing On / Off. */
  reasons?: Choice[];
}
export interface MetricSection { id: string; title: string; metrics: Metric[]; }

const YES_NO: Choice[] = [['successful', 'Successful'], ['unsuccessful', 'Unsuccessful']];

/* ── Club (team) tracker ────────────────────────────────────── */
export const CLUB_SECTIONS: MetricSection[] = [
  { id: 'attack', title: 'Attack', metrics: [
    { key: 'goals', label: 'Goal', icon: 'fa-futbol', types: [['shot', 'Shot'], ['header', 'Header'], ['penalty', 'Penalty']] },
    { key: 'assists', label: 'Assist', icon: 'fa-hands-helping', types: [['open_play', 'Open Play'], ['set_piece', 'Set Piece'], ['transition', 'Transition']] },
    { key: 'shots', label: 'Shot', icon: 'fa-crosshairs', outcomes: [['on_target', 'On Target'], ['off_target', 'Off Target'], ['blocked', 'Blocked'], ['woodwork', 'Woodwork']], types: [['foot', 'Foot'], ['header', 'Header'], ['set_piece', 'Set Piece']] },
    { key: 'passes', label: 'Pass', icon: 'fa-right-left', outcomes: YES_NO, types: [['short_medium', 'Short / Medium'], ['long', 'Long'], ['through_ball', 'Through Ball']] },
    { key: 'crosses', label: 'Cross', icon: 'fa-share', outcomes: YES_NO, types: [['open_play', 'Open Play'], ['cutback', 'Cutback'], ['set_piece', 'Set Piece']] },
    { key: 'corners', label: 'Corner', icon: 'fa-flag', types: [['corner_kick', 'Corner Kick']] },
  ] },
  { id: 'defence', title: 'Defence', metrics: [
    { key: 'tackles', label: 'Tackle', icon: 'fa-shield-halved', outcomes: [['won', 'Won'], ['lost', 'Lost'], ['foul', 'Foul']], types: [['standing', 'Standing'], ['sliding', 'Sliding / Recovery'], ['pressing', 'Pressing']] },
    { key: 'interceptions', label: 'Interception', icon: 'fa-hand', types: [['pass', 'Pass'], ['cross', 'Cross'], ['shot', 'Shot / Pass Block']] },
    { key: 'duels', label: 'Aerial Duel', icon: 'fa-arrows-up-down', types: [['aerial', 'Aerial']] },
    { key: 'saves', label: 'Save', icon: 'fa-hands', types: [['open_play', 'Open Play'], ['close', 'Close-range / 1v1'], ['set_piece', 'Set Piece / Penalty']] },
  ] },
  { id: 'discipline', title: 'Discipline', metrics: [
    { key: 'fouls_committed', label: 'Foul', icon: 'fa-hand-fist', types: [['tactical', 'Tactical / Challenge'], ['handball', 'Handball'], ['dangerous', 'Dangerous Area']] },
    { key: 'offsides', label: 'Offside', icon: 'fa-flag-checkered', types: [['attacking', 'Attacking'], ['set_piece', 'Set Piece'], ['other', 'Other']] },
    { key: 'cards', label: 'Card', icon: 'fa-square', types: [['yellow', 'Yellow'], ['red', 'Straight Red']] },
    { key: 'substitutions', label: 'Substitution', icon: 'fa-people-arrows', types: [['substitution', 'Substitution']] },
  ] },
];
export const CLUB_METRICS: Record<string, Metric> = Object.fromEntries(CLUB_SECTIONS.flatMap((s) => s.metrics.map((m) => [m.key, m])));
/** The only club-tracker actions that name a player. Every other button is a team count. */
export const PLAYER_ATTRIBUTED = new Set(['goals', 'assists', 'cards', 'substitutions']);
export const CLUB_FAILURES = new Set(['unsuccessful', 'lost', 'foul', 'off_target', 'blocked', 'woodwork']);

/* ── Outcomes: what counts as a success (green tick) and a failure (red cross) ── */
export type Tone = 'ok' | 'bad' | 'neutral';
const SUCCESS_OUTCOMES = new Set(['successful', 'won', 'on_target', 'saved']);
const FAILURE_OUTCOMES = new Set(['unsuccessful', 'lost', 'foul', 'off_target', 'blocked', 'woodwork', 'goal']);
/** A shot that misses the goal is neither a save nor a goal conceded for the goalkeeper who faced it. */
export const outcomeTone = (metric: string, outcome: string | null | undefined): Tone => {
  const value = String(outcome ?? '');
  if (metric === 'shots_faced' && value === 'off_target') return 'neutral';
  return SUCCESS_OUTCOMES.has(value) ? 'ok' : FAILURE_OUTCOMES.has(value) ? 'bad' : 'neutral';
};

/* ── Player tracker ─────────────────────────────────────────── */
export const PLAYER_SECTIONS: MetricSection[] = [
  { id: 'attack', title: 'Attack', metrics: [
    { key: 'goals', label: 'Goals', icon: 'fa-futbol', outfieldOnly: true, types: [['open_play', 'Open Play'], ['set_piece', 'Set Piece'], ['penalty', 'Penalty'], ['free_kick', 'Free Kick']] },
    { key: 'shots', label: 'Shots', icon: 'fa-crosshairs', outfieldOnly: true, outcomes: [['on_target', 'On Target'], ['off_target', 'Off Target'], ['blocked', 'Blocked'], ['woodwork', 'Woodwork']], types: [['foot', 'Foot'], ['header', 'Header'], ['set_piece', 'Set Piece']] },
    { key: 'assists', label: 'Assists', icon: 'fa-hands-helping', outfieldOnly: true, types: [['open_play', 'Open Play'], ['set_piece', 'Set Piece'], ['transition', 'Transition']] },
    { key: 'key_passes', label: 'Key Passes', icon: 'fa-lightbulb', outfieldOnly: true, types: [['open_play', 'Open Play'], ['set_piece', 'Set Piece'], ['penetrative', 'Penetrative / Delivery']] },
    { key: 'crosses', label: 'Crosses', icon: 'fa-share', outfieldOnly: true, outcomes: YES_NO, types: [['open_play', 'Open Play'], ['cutback', 'Cutback'], ['set_piece', 'Set Piece']] },
    { key: 'passes', label: 'Passes', icon: 'fa-right-left', outfieldOnly: true, outcomes: YES_NO, types: [['short_medium', 'Short / Medium'], ['long', 'Long'], ['through_ball', 'Through Ball']] },
    { key: 'dribbles', label: 'Dribbles', icon: 'fa-person-running', outfieldOnly: true, goalkeeperAvailable: true, outcomes: YES_NO, types: [['standard', 'Standard'], ['progressive', 'Progressive'], ['take_on', 'Take-On']] },
    { key: 'carries', label: 'Carries', icon: 'fa-road', outfieldOnly: true, outcomes: YES_NO, types: [['standard', 'Standard'], ['progressive', 'Progressive'], ['final_third', 'Final Third']] },
    { key: 'big_chances', label: 'Big Chances', icon: 'fa-star', outfieldOnly: true, types: [['created', 'Created'], ['missed', 'Missed']] },
  ] },
  { id: 'defence', title: 'Defence', metrics: [
    { key: 'tackles', label: 'Tackles', icon: 'fa-shield-halved', outfieldOnly: true, outcomes: [['won', 'Won'], ['lost', 'Lost'], ['foul', 'Foul']], types: [['standing', 'Standing'], ['sliding', 'Sliding / Recovery'], ['pressing', 'Pressing']] },
    { key: 'duels', label: 'Duels', icon: 'fa-arrows-up-down', outfieldOnly: true, goalkeeperAvailable: true, outcomes: [['won', 'Won'], ['lost', 'Lost']], types: [['ground', 'Ground'], ['aerial', 'Aerial'], ['loose_ball', 'Loose Ball']] },
    { key: 'recoveries', label: 'Recoveries', icon: 'fa-rotate', outfieldOnly: true, types: [['defensive', 'Defensive Third'], ['midfield', 'Midfield / Second Ball'], ['attacking', 'Attacking Third']] },
    { key: 'interceptions', label: 'Interceptions', short: 'Intercept.', icon: 'fa-hand', outfieldOnly: true, goalkeeperAvailable: true, types: [['pass', 'Pass'], ['cross', 'Cross'], ['shot', 'Shot / Pass Block']] },
    { key: 'clearances', label: 'Clearances', icon: 'fa-broom', outfieldOnly: true, goalkeeperAvailable: true, types: [['headed', 'Headed'], ['kicked', 'Kicked'], ['other', 'Other']] },
    { key: 'blocks', label: 'Blocks', icon: 'fa-stop', outfieldOnly: true, types: [['shot', 'Shot'], ['pass', 'Pass'], ['cross', 'Cross']] },
    { key: 'fouls_won', label: 'Fouls Won', icon: 'fa-scale-balanced', outfieldOnly: true, goalkeeperAvailable: true, types: [['attacking', 'Attacking Third'], ['midfield', 'Midfield'], ['defensive', 'Defensive Third']] },
    { key: 'fouls_committed', label: 'Fouls Committed', short: 'Fouls', icon: 'fa-hand-fist', outfieldOnly: true, goalkeeperAvailable: true, types: [['tactical', 'Tactical / Challenge'], ['handball', 'Handball'], ['dangerous', 'Dangerous Area']] },
    { key: 'defensive_errors', label: 'Defensive Errors', short: 'Def. Errors', icon: 'fa-triangle-exclamation', outfieldOnly: true, types: [['led_to_shot', 'Led to Shot'], ['led_to_goal', 'Led to Goal'], ['possession_loss', 'Possession Loss']] },
  ] },
  { id: 'discipline', title: 'Discipline', metrics: [
    { key: 'cards', label: 'Cards', icon: 'fa-square', outfieldOnly: true, goalkeeperAvailable: true, types: [['yellow', 'Yellow'], ['second_yellow', 'Second Yellow'], ['red', 'Straight Red']] },
    { key: 'offsides', label: 'Offsides', icon: 'fa-flag-checkered', outfieldOnly: true, types: [['attacking', 'Attacking'], ['set_piece', 'Set Piece'], ['other', 'Other']] },
    { key: 'substitutions', label: 'Substitution', icon: 'fa-people-arrows', goalkeeperAvailable: true, types: [['on', 'Came On'], ['off', 'Went Off']], reasons: [['tactical', 'Tactical'], ['injury', 'Injury'], ['forced', 'Forced']] },
  ] },
  { id: 'advanced', title: 'Advanced', metrics: [
    { key: 'pressure_actions', label: 'Pressure Actions', short: 'Pressure', icon: 'fa-compress', outfieldOnly: true, outcomes: YES_NO, types: [['press', 'Press'], ['counterpress', 'Counterpress'], ['pressure_on_ball', 'Pressure on Ball']] },
    { key: 'possession_losses', label: 'Possession Losses', short: 'Poss. Lost', icon: 'fa-exclamation', outfieldOnly: true, types: [['dispossessed', 'Dispossessed'], ['bad_touch', 'Bad Touch'], ['misplaced_pass', 'Misplaced Pass']] },
  ] },
  { id: 'goalkeeping', title: 'Goalkeeping', metrics: [
    { key: 'saves', label: 'Saves', icon: 'fa-hands', goalkeeperOnly: true, types: [['open_play', 'Open Play'], ['close', 'Close-range / 1v1'], ['set_piece', 'Set Piece / Penalty']] },
    { key: 'shots_faced', label: 'Shots Faced', icon: 'fa-crosshairs', goalkeeperOnly: true, outcomes: [['saved', 'Saved'], ['goal', 'Goal'], ['off_target', 'Off Target / Missed']], types: [['open_play', 'Open Play'], ['set_piece', 'Set Piece'], ['penalty', 'Penalty']] },
    { key: 'claims', label: 'Claims', icon: 'fa-hand', goalkeeperOnly: true, outcomes: YES_NO, types: [['high_low_cross', 'High / Low Cross'], ['set_piece', 'Set Piece'], ['aerial_other', 'Aerial / Other']] },
    { key: 'punches', label: 'Punches', icon: 'fa-hand-back-fist', goalkeeperOnly: true, outcomes: YES_NO, types: [['cross', 'Cross'], ['under_pressure', 'Under Pressure'], ['other', 'Other']] },
    { key: 'distribution', label: 'Distribution', icon: 'fa-right-left', goalkeeperOnly: true, outcomes: YES_NO, types: [['short', 'Short Pass'], ['long', 'Long Pass'], ['restart', 'Restart']] },
  ] },
];
export const PLAYER_METRICS: Record<string, Metric> = Object.fromEntries(PLAYER_SECTIONS.flatMap((s) => s.metrics.map((m) => [m.key, m])));

export const isGoalkeeper = (position: string): boolean => /^(gk|g)$|keeper|goalie/i.test(String(position || '').trim());

const CATEGORY_ALIASES: Record<string, string> = {
  pro: 'professional', professional: 'professional', professionals: 'professional', 'semi pro': 'semi-professional', 'semi professional': 'semi-professional',
  academy: 'academy', academies: 'academy', youth: 'academy', university: 'university', universities: 'university', varsity: 'university',
};
export const playerCategory = (value: string): string => CATEGORY_ALIASES[String(value || '').trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')] || 'others';

/** The metrics offered for a position and level: the Advanced section is for professional players only. */
export function sectionsFor(position: string, category: string): MetricSection[] {
  const keeper = isGoalkeeper(position);
  const professional = playerCategory(category) === 'professional';
  const sections = PLAYER_SECTIONS
    .filter((section) => professional || section.id !== 'advanced')
    .map((section) => ({ ...section, metrics: section.metrics.filter((m) => (keeper ? m.goalkeeperOnly || m.goalkeeperAvailable : !m.goalkeeperOnly)) }))
    .filter((section) => section.metrics.length);
  if (!keeper) return sections;
  const order = ['goalkeeping', 'defence', 'attack', 'discipline', 'advanced'];
  return sections.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

const HEATMAP_OUTFIELD = new Set(['goals', 'assists', 'shots', 'passes', 'dribbles', 'crosses', 'fouls_won', 'possession_losses', 'duels', 'tackles', 'interceptions', 'clearances', 'offsides', 'key_passes', 'carries', 'blocks', 'recoveries', 'defensive_errors', 'pressure_actions']);
const HEATMAP_KEEPER = new Set(['saves', 'shots_faced', 'punches', 'claims', 'distribution', 'clearances', 'interceptions', 'duels', 'tackles', 'fouls_won']);
export const needsLocation = (metric: string, position: string): boolean => (isGoalkeeper(position) ? HEATMAP_KEEPER : HEATMAP_OUTFIELD).has(metric);

/** Singular event names the server maps back to a metric (_EVENT_TYPE_TO_METRIC). */
export const EVENT_TYPE: Record<string, string> = {
  goals: 'goal', assists: 'assist', shots: 'shot', passes: 'pass', dribbles: 'dribble', crosses: 'cross', fouls_won: 'foul_won', fouls_committed: 'foul_committed',
  duels: 'duel', tackles: 'tackle', interceptions: 'interception', clearances: 'clearance', key_passes: 'key_pass', carries: 'carry', blocks: 'block',
  recoveries: 'recovery', defensive_errors: 'defensive_error', pressure_actions: 'pressure_action', saves: 'save', punches: 'punch', distribution: 'distribution',
  cards: 'card', offsides: 'offside', substitutions: 'substitution', big_chances: 'big_chance', possession_losses: 'possession_loss', shots_faced: 'shot_faced', claims: 'claim',
};

/** Counters a single action also feeds (the server adds them to the player's totals). */
export function derivedContributions(key: string, outcome: string | null, type: string): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (stat: string) => { out[stat] = (out[stat] || 0) + 1; };
  if (key === 'goals') { add('shots'); add('shots_on_target'); if (type === 'penalty') add('penalty_goals'); if (type === 'free_kick') add('free_kick_goals'); }
  if (key === 'shots') { if (outcome === 'on_target') add('shots_on_target'); if (outcome === 'blocked') add('shots_blocked'); }
  if (key === 'assists' || key === 'key_passes') add('chances_created');
  if (key === 'passes') { add('passes_attempted'); if (outcome === 'successful') add('passes_completed'); if (type === 'through_ball') add('through_balls'); }
  if (key === 'dribbles' && type === 'progressive') add('progressive_dribbles');
  if (key === 'carries') { if (type === 'progressive') add('progressive_carries'); if (type !== 'standard') add('final_third_entries'); }
  if (key === 'duels') add(outcome === 'won' ? 'duels_won' : 'duels_lost');
  if (key === 'cards') { if (type !== 'red') add('yellow_cards'); if (type !== 'yellow') add('red_cards'); }
  if (key === 'shots_faced') { if (outcome === 'saved' || outcome === 'goal') add('shots_on_target_faced'); if (outcome === 'saved') add('saves'); if (outcome === 'goal') { add('goals_conceded'); if (type === 'penalty') add('penalty_goals_conceded'); } }
  return out;
}
export const label = (value: string | null | undefined): string => String(value ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
