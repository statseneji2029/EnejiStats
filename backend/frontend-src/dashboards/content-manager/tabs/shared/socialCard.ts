/**
 * Social performance card — draws a 1080 × 1350 PNG of one recorded match.
 * Only figures present in the recorded statistics are drawn; nothing is estimated.
 */
import { bootstrap } from '../../api';
import { fmtDate, initials } from '../../lib/format';
import type { Dict, PlayerStatsMatch } from '../../types';
import { matchFacts, statValue } from './stats';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;
const FONT = '"Segoe UI", Tahoma, Geneva, Verdana, sans-serif';

/** [label, statistic keys] — a row is drawn only when the match carries one of the keys. */
const DETAIL_STATS: [string, string[]][] = [
  ['Shots', ['shots', 'total_shots']], ['Shots on target', ['shots_on_target', 'shotsOnTarget']], ['Key passes', ['key_passes', 'keyPasses']],
  ['Passes completed', ['passes_completed', 'passesCompleted']], ['Pass accuracy %', ['pass_accuracy', 'passAccuracy']], ['Dribbles', ['dribbles', 'successful_dribbles']],
  ['Tackles won', ['tackles_won', 'tacklesWon', 'tackles']], ['Interceptions', ['interceptions']], ['Clearances', ['clearances']],
  ['Saves', ['saves']], ['Aerial duels won', ['aerial_duels_won', 'aerials_won']], ['Fouls won', ['fouls_won', 'foulsWon']],
];

const loadImage = (src: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('image unavailable'));
  image.src = src;
});

const roundRect = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r);
  c.closePath();
};

/** Shrinks the font until the text fits the width. */
const fitText = (c: CanvasRenderingContext2D, text: string, weight: number, size: number, maxWidth: number) => {
  let px = size;
  do { c.font = `${weight} ${px}px ${FONT}`; px -= 2; } while (c.measureText(text).width > maxWidth && px > 18);
};

export const cardFileName = (player: Dict, match: PlayerStatsMatch): string => {
  const slug = String(player.name || 'player').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'player';
  return `enejistats-${slug}-${String(matchFacts(match).date || 'match').slice(0, 10)}.png`;
};

export async function drawSocialCard(canvas: HTMLCanvasElement, player: Dict, match: PlayerStatsMatch): Promise<void> {
  canvas.width = CARD_WIDTH; canvas.height = CARD_HEIGHT;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('This browser cannot draw the card.');
  const facts = matchFacts(match);

  const background = c.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
  background.addColorStop(0, '#08111f'); background.addColorStop(0.5, '#0e2444'); background.addColorStop(1, '#004aad');
  c.fillStyle = background; c.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  c.fillStyle = 'rgba(255,215,0,0.9)'; c.fillRect(0, 0, CARD_WIDTH, 10);

  // Brand row
  c.textBaseline = 'alphabetic'; c.textAlign = 'left';
  try { const logo = await loadImage(bootstrap.brandLogo); c.drawImage(logo, 70, 44, 64, 64); } catch { /* the wordmark stands alone */ }
  c.font = `900 40px ${FONT}`; c.fillStyle = '#ffffff'; c.fillText('Eneji', 150, 92);
  c.fillStyle = '#ffd700'; c.fillText('Stats', 150 + c.measureText('Eneji').width, 92);
  c.textAlign = 'right'; c.font = `800 24px ${FONT}`; c.fillStyle = '#ffd700'; c.fillText('MATCH PERFORMANCE', CARD_WIDTH - 70, 90);
  c.fillStyle = 'rgba(255,255,255,0.16)'; c.fillRect(70, 128, CARD_WIDTH - 140, 2);

  // Player photo (or initials)
  const cx = CARD_WIDTH / 2, cy = 268, radius = 112;
  c.save(); c.beginPath(); c.arc(cx, cy, radius, 0, Math.PI * 2); c.closePath(); c.clip();
  c.fillStyle = '#1b3a6b'; c.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  let drawn = false;
  const photo = player.photo_url || player.photoUrl;
  if (photo) {
    try {
      const image = await loadImage(String(photo));
      const scale = Math.max((radius * 2) / image.width, (radius * 2) / image.height);
      c.drawImage(image, cx - (image.width * scale) / 2, cy - (image.height * scale) / 2, image.width * scale, image.height * scale);
      drawn = true;
    } catch { /* initials are drawn instead */ }
  }
  if (!drawn) { c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.font = `900 84px ${FONT}`; c.fillText(initials(player.name), cx, cy + 30); }
  c.restore();
  c.lineWidth = 6; c.strokeStyle = '#ffd700'; c.beginPath(); c.arc(cx, cy, radius + 3, 0, Math.PI * 2); c.stroke();

  // Identity and fixture
  c.textAlign = 'center'; c.fillStyle = '#ffffff';
  fitText(c, String(player.name || 'Player'), 900, 56, CARD_WIDTH - 140); c.fillText(String(player.name || 'Player'), cx, 452);
  c.fillStyle = '#cbd5e1';
  const identity = [player.club_name || player.club, player.position].filter((v) => v && v !== 'Unattached').join('  •  ');
  if (identity) { fitText(c, identity, 700, 26, CARD_WIDTH - 140); c.fillText(identity, cx, 494); }
  c.fillStyle = '#ffffff';
  const fixture = `${facts.home}  vs  ${facts.away}`;
  fitText(c, fixture, 800, 34, CARD_WIDTH - 140); c.fillText(fixture, cx, 566);
  if (facts.hasScore) { c.fillStyle = '#ffd700'; c.font = `900 62px ${FONT}`; c.fillText(`${facts.homeScore}  –  ${facts.awayScore}`, cx, 640); }
  c.fillStyle = '#cbd5e1'; c.font = `600 24px ${FONT}`;
  c.fillText([fmtDate(facts.date), facts.competition].filter((v) => v && v !== '—').join('  •  '), cx, facts.hasScore ? 684 : 612);

  // Headline tiles
  const headline: [string, string][] = [
    ['GOALS', String(statValue(match, 'goals', 'total_goals') ?? '—')], ['ASSISTS', String(statValue(match, 'assists', 'total_assists') ?? '—')],
    ['MINUTES', String(facts.minutes === '' ? '—' : facts.minutes)], ['RATING', String(facts.rating)],
  ];
  headline.forEach(([label, value], index) => {
    const x = 70 + index * 240;
    c.fillStyle = 'rgba(255,255,255,0.10)'; roundRect(c, x, 726, 220, 140, 20); c.fill();
    c.textAlign = 'center'; c.fillStyle = '#ffffff'; c.font = `900 52px ${FONT}`; c.fillText(value, x + 110, 802);
    c.fillStyle = '#cbd5e1'; c.font = `700 19px ${FONT}`; c.fillText(label, x + 110, 840);
  });

  // Detail rows: only statistics the match actually recorded
  const details = DETAIL_STATS.map(([label, keys]): [string, number | string | null] => [label, statValue(match, ...keys)]).filter(([, value]) => value !== null).slice(0, 8);
  if (details.length) {
    c.textAlign = 'left'; c.fillStyle = '#ffffff'; c.font = `900 25px ${FONT}`; c.fillText('MATCH STATISTICS', 70, 930);
    details.forEach(([label, value], index) => {
      const x = 70 + (index % 2) * 480, y = 956 + Math.floor(index / 2) * 70;
      c.fillStyle = 'rgba(255,255,255,0.08)'; roundRect(c, x, y, 460, 54, 12); c.fill();
      c.textAlign = 'left'; c.fillStyle = '#cbd5e1'; c.font = `600 21px ${FONT}`; c.fillText(label, x + 18, y + 35);
      c.textAlign = 'right'; c.fillStyle = '#ffffff'; c.font = `900 23px ${FONT}`; c.fillText(String(value), x + 442, y + 35);
    });
  }

  c.textAlign = 'left'; c.fillStyle = '#cbd5e1'; c.font = `600 18px ${FONT}`;
  c.fillText('Statistics recorded by EnejiStats data officers', 70, CARD_HEIGHT - 52);
}

export const canvasToBlob = (canvas: HTMLCanvasElement): Promise<Blob> => new Promise((resolve, reject) => {
  try { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be created.'))), 'image/png'); }
  catch { reject(new Error('The player photo cannot be exported from this browser.')); }
});

export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.rel = 'noopener';
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
};
