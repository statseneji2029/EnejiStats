/**
 * Positions — this dashboard's own copy of the platform position rules (backend/app/positions.py).
 *
 * Two facts are kept apart on every screen:
 *   · the registered profile — one primary position, any number of secondary: "LB (CM, RM)";
 *   · the match — the position started in, then every position moved to: "LB (CM)".
 * The category (Goalkeeper, Defender, Midfielder, Attacker) always comes from the position.
 */
export type PositionCategory = 'Goalkeeper' | 'Defender' | 'Midfielder' | 'Attacker';
export const POSITION_CATEGORIES: PositionCategory[] = ['Goalkeeper', 'Defender', 'Midfielder', 'Attacker'];

/** code → [full name, category]; the order is the order offered in every picker. */
export const POSITION_CATALOGUE: Record<string, [string, PositionCategory]> = {
  GK: ['Goalkeeper', 'Goalkeeper'],
  LB: ['Left Back', 'Defender'], LCB: ['Left Centre Back', 'Defender'], CB: ['Centre Back', 'Defender'], RCB: ['Right Centre Back', 'Defender'],
  RB: ['Right Back', 'Defender'], LWB: ['Left Wing Back', 'Defender'], RWB: ['Right Wing Back', 'Defender'], SW: ['Sweeper', 'Defender'],
  CDM: ['Central Defensive Midfielder', 'Midfielder'], LDM: ['Left Defensive Midfielder', 'Midfielder'], RDM: ['Right Defensive Midfielder', 'Midfielder'],
  DM: ['Defensive Midfielder', 'Midfielder'], CM: ['Central Midfielder', 'Midfielder'], LCM: ['Left Central Midfielder', 'Midfielder'],
  RCM: ['Right Central Midfielder', 'Midfielder'], CAM: ['Central Attacking Midfielder', 'Midfielder'], AM: ['Attacking Midfielder', 'Midfielder'],
  LM: ['Left Midfielder', 'Midfielder'], RM: ['Right Midfielder', 'Midfielder'],
  LW: ['Left Winger', 'Attacker'], RW: ['Right Winger', 'Attacker'], SS: ['Second Striker', 'Attacker'], CF: ['Centre Forward', 'Attacker'],
  ST: ['Striker', 'Attacker'], LS: ['Left Striker', 'Attacker'], RS: ['Right Striker', 'Attacker'],
};
export const POSITION_CODES: string[] = Object.keys(POSITION_CATALOGUE);
/** Category → codes, for grouped pickers. */
export const POSITION_GROUPS: [PositionCategory, string[]][] = POSITION_CATEGORIES.map((category) => [category, POSITION_CODES.filter((code) => POSITION_CATALOGUE[code][1] === category)]);

const CODE_ALIASES: Record<string, string> = {
  G: 'GK', GOALIE: 'GK', D: 'CB', DF: 'CB', DEF: 'CB', M: 'CM', MF: 'CM', MID: 'CM', F: 'CF', FW: 'CF', FWD: 'CF', LF: 'LW', RF: 'RW', LWF: 'LW', RWF: 'RW',
  B2B: 'CM', IF: 'SS', DMF: 'CDM', CMF: 'CM', AMF: 'CAM', LMF: 'LM', RMF: 'RM', LCDM: 'LDM', RCDM: 'RDM', LAM: 'CAM', RAM: 'CAM', LCF: 'LS', RCF: 'RS',
};
const NAME_ALIASES: Record<string, string> = {
  goalkeeper: 'GK', 'goal keeper': 'GK', keeper: 'GK', 'left back': 'LB', 'left full back': 'LB', 'left fullback': 'LB', 'right back': 'RB', 'right full back': 'RB',
  'right fullback': 'RB', 'left centre back': 'LCB', 'left center back': 'LCB', 'right centre back': 'RCB', 'right center back': 'RCB', 'centre back': 'CB',
  'center back': 'CB', 'central defender': 'CB', 'centre half': 'CB', defender: 'CB', 'left wing back': 'LWB', 'right wing back': 'RWB', sweeper: 'SW',
  'defensive midfielder': 'CDM', 'central defensive midfielder': 'CDM', 'holding midfielder': 'CDM', 'left defensive midfielder': 'LDM',
  'right defensive midfielder': 'RDM', 'central midfielder': 'CM', 'centre midfielder': 'CM', 'center midfielder': 'CM', midfielder: 'CM',
  'left central midfielder': 'LCM', 'right central midfielder': 'RCM', 'attacking midfielder': 'CAM', 'central attacking midfielder': 'CAM',
  'left midfielder': 'LM', 'right midfielder': 'RM', 'left mid': 'LM', 'right mid': 'RM', 'left winger': 'LW', 'left wing': 'LW', 'right winger': 'RW',
  'right wing': 'RW', 'second striker': 'SS', 'centre forward': 'CF', 'center forward': 'CF', forward: 'CF', striker: 'ST', attacker: 'ST',
  'left striker': 'LS', 'right striker': 'RS',
};
const CATEGORY_ALIASES: Record<string, PositionCategory> = {
  goalkeeper: 'Goalkeeper', goalkeepers: 'Goalkeeper', defender: 'Defender', defenders: 'Defender', defence: 'Defender', defense: 'Defender',
  midfielder: 'Midfielder', midfielders: 'Midfielder', midfield: 'Midfielder', attacker: 'Attacker', attackers: 'Attacker', attack: 'Attacker',
  forward: 'Attacker', forwards: 'Attacker',
};

/** The catalogue code for a code, a lineup slot ("LCM-1") or a full name; '' when unknown. */
export function canonicalPosition(value: unknown): string {
  const raw = String(value ?? '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const code = raw.replace(/[-_ ]?\d+$/, '').toUpperCase().replace(/ /g, '');
  if (POSITION_CATALOGUE[code]) return code;
  if (CODE_ALIASES[code]) return CODE_ALIASES[code];
  return NAME_ALIASES[raw.toLowerCase().replace(/-/g, ' ')] ?? '';
}
/** Canonical code, or the stored text unchanged for an older value outside the catalogue. */
export const positionCode = (value: unknown): string => canonicalPosition(value) || String(value ?? '').trim();
export const positionName = (value: unknown): string => { const code = canonicalPosition(value); return code ? POSITION_CATALOGUE[code][0] : String(value ?? '').trim(); };
export function positionCategory(value: unknown): PositionCategory | '' {
  const code = canonicalPosition(value);
  if (code) return POSITION_CATALOGUE[code][1];
  return CATEGORY_ALIASES[String(value ?? '').trim().toLowerCase()] ?? '';
}
export const isGoalkeeperPosition = (value: unknown): boolean => positionCategory(value) === 'Goalkeeper';

/** A list from an array, a JSON array string or a comma separated string. */
export function positionList(value: unknown): string[] {
  if (value === null || value === undefined || value === '') return [];
  let items: unknown = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (text.startsWith('[')) { try { items = JSON.parse(text); } catch { items = text.replace(/^\[|\]$/g, '').split(/[,;/|]/); } } else items = text.split(/[,;/|]/);
  }
  return (Array.isArray(items) ? items : [items]).map((item) => String(item ?? '').replace(/["']/g, '').trim()).filter(Boolean);
}
/** Codes in first-seen order, no repeats, nothing from `exclude`. */
export function uniquePositions(values: unknown[], exclude: unknown[] = []): string[] {
  const seen = new Set(exclude.map((item) => positionCode(item).toUpperCase()).filter(Boolean));
  const out: string[] = [];
  values.forEach((item) => { const code = positionCode(item); const key = code.toUpperCase(); if (code && !seen.has(key)) { seen.add(key); out.push(code); } });
  return out;
}
/** "LB (CM, RM)" — the one display format for a profile and for a match. */
export function formatPositions(primary: unknown, others: unknown = []): string {
  const first = positionCode(primary);
  const rest = uniquePositions(positionList(others), [first]);
  if (!first) return rest.join(', ');
  return rest.length ? `${first} (${rest.join(', ')})` : first;
}

export interface ProfilePositions { primary: string; secondary: string[]; category: PositionCategory | ''; display: string; }
/** The registered positions of a player record, whatever field names it uses. */
export function profilePositions(player: Record<string, any> | null | undefined): ProfilePositions {
  const p = player ?? {};
  const primary = positionCode(p.primary_position || p.preferred_position || p.preferredPosition || p.position || p.playing_position || '');
  const secondary = uniquePositions(positionList(p.secondary_positions ?? p.secondaryPositions ?? []), [primary]);
  const category = positionCategory(primary) || positionCategory(p.position_category || p.positionCategory || p.position_group || '');
  return { primary, secondary, category, display: formatPositions(primary, secondary) };
}

export interface MatchPositions { start: string; played: string[]; changed: string[]; display: string; category: PositionCategory | ''; }
/** Where a player played in one match: start outside the bracket, changes inside — "LB (CM)". */
export function matchPositions(match: Record<string, any> | null | undefined, fallback: unknown = ''): MatchPositions {
  const m = match ?? {};
  const timeline: Record<string, any>[] = Array.isArray(m.position_timeline) ? m.position_timeline : Array.isArray(m.positionTimeline) ? m.positionTimeline : [];
  const final = positionCode(m.final_position || m.position || m.player_position || '');
  const start = positionCode(m.start_position || m.main_position || m.mainPosition || timeline[0]?.position || final || m.match_position || m.role || fallback);
  const listed = Array.isArray(m.positions_played) && m.positions_played.length ? m.positions_played : [start, ...timeline.map((row) => row?.position), final];
  const played = uniquePositions([start, ...listed]);
  const changed = played.filter((code) => code !== start);
  return { start, played, changed, display: formatPositions(start, changed), category: positionCategory(start) };
}
/** Text for one match's position line; prefers the server's own text when it sent one. */
export const matchPositionText = (match: Record<string, any> | null | undefined, fallback: unknown = ''): string =>
  String(match?.position_display || '').trim() || matchPositions(match, fallback).display;
