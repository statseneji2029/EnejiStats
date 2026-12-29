// @ts-nocheck — ported from the original EnejiStats dashboard; logic preserved line for line.
/** Match share card — renders the branded 1080×1350 match report PNG on a canvas for sharing or download. */
import {
  fmtDate, getCategoryPolicy, getDerivedMetricData, getExceptionalContribution, field, fieldByKey, statFieldHasData, getStatValue, readFirst, matchDate, matchTeamName, matchScore, venueName, venueAddress, matchMinutes,
} from './engine';

export const SHARE_TEMPLATE_URL = window.ENEJISTATS_SHARE_TEMPLATE_URL || '/static/images/players-match-report-template.png';
export const loadShareImage = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  if (/^https?:\/\//i.test(src)) image.crossOrigin = 'anonymous';
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error(`Unable to load share image: ${src}`));
  image.src = src;
});
export const fitCanvasText = (ctx, text, x, y, maxWidth, size, weight = 700, color = '#ffffff', family = 'Arial, sans-serif') => {
  const value = text === null || text === undefined || text === '' ? '—' : String(text);
  let fontSize = size;
  do {
    ctx.font = `${weight} ${fontSize}px ${family}`;
    fontSize -= 1;
  } while (ctx.measureText(value).width > maxWidth && fontSize > 12);
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
};
export const shareMetricValue = (value, hasValue = true) => hasValue ? value : '—';
export const getShareCardMetrics = (posGroup, stats, playerCategory = 'professional') => {
  const d = getDerivedMetricData(stats);
  const s = stats || {};
  const metrics = [];
  const add = (label, value, available) => {
    if (available && !metrics.some(metric => metric[0] === label)) metrics.push([label, value, true]);
  };
  const addField = (label, key) => {
    const field = fieldByKey(key);
    if (field && statFieldHasData(s, field)) add(label, getStatValue(s, field), true);
  };
  const addPassMetrics = () => {
    if (d.totalPasses > 0) {
      add('PASSES COMPLETED', d.completedPasses, true);
      add('PASS ACCURACY', d.passCompletion, true);
    }
  };
  if (posGroup === 'Goalkeeper') {
    addField('SAVES', 'saves');
    add('SAVE PERCENTAGE', d.savePercentage, d.shotsFaced > 0);
    add('SHOTS FACED', d.shotsFaced, d.shotsFaced > 0 || statFieldHasData(s, fieldByKey('shots_faced')));
    // A goalkeeper's passing is their distribution.
    add('DISTRIBUTION', d.totalDistribution, d.totalDistribution > 0);
    add('DISTRIBUTION ACCURACY', d.distributionCompletion, d.totalDistribution > 0);
    addField('CLEAN SHEETS', 'clean_sheets');
    addField('GOALS CONCEDED', 'goals_conceded');
    addField('PENALTY SAVES', 'penalty_saves');
    addField('PUNCHES', 'punches');
    addField('CLAIMS', 'claims');
    addField('INTERCEPTIONS', 'interceptions');
    addField('CLEARANCES', 'clearances');
  } else if (posGroup === 'Defender') {
    addField('TACKLES WON', 'tackles_won');
    add('TACKLE SUCCESS', d.tackleSuccess, d.tacklesWon + d.tacklesLost > 0);
    addField('INTERCEPTIONS', 'interceptions');
    addField('CLEARANCES', 'clearances');
    addPassMetrics();
    add('AERIAL DUEL SUCCESS', d.aerialSuccess, d.aerialWon + d.aerialLost > 0);
    addField('RECOVERIES', 'recoveries');
    addField('BLOCKS', 'blocks');
    add('GOAL CONTRIBUTIONS', d.goalContributions, d.goals + d.assists > 0);
  } else {
    addField('GOALS', 'goals');
    addField('ASSISTS', 'assists');
    add('TOTAL SHOTS', d.totalShots, d.totalShots > 0 || statFieldHasData(s, fieldByKey('shots')));
    add('SHOTS ON TARGET', d.shotsOnTarget, d.shotsOnTarget > 0 || statFieldHasData(s, fieldByKey('shots_on_target')));
    addPassMetrics();
    addField('KEY PASSES', 'key_passes');
    addField('DRIBBLES WON', 'successful_dribbles');
    addField('CARRIES', 'carries');
    addField('CROSSES', 'successful_crosses');
    add('GOAL CONTRIBUTIONS', d.goalContributions, d.goals + d.assists > 0);
    addField('INTERCEPTIONS', 'interceptions');
  }
  if (getCategoryPolicy(playerCategory).includeAdvanced) {
    addField('PROGRESSIVE PASSES', 'progressive_passes');
    addField('PROGRESSIVE CARRIES', 'progressive_carries');
  }
  const exceptional = getExceptionalContribution(posGroup, s);
  add('OUT-OF-POSITION', exceptional, !!exceptional);
  return metrics;
};
export const createMatchSharePng = async ({ player, match, playerRole, playerPosition, playerCategory, fullName, photoUrl }) => {
  if (!match) throw new Error('Select a match before creating a share image.');
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot create share images.');
  try {
    const template = await loadShareImage(SHARE_TEMPLATE_URL);
    ctx.drawImage(template, 0, 0, canvas.width, canvas.height);
  } catch {
    ctx.fillStyle = '#0d174f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#ffbd00'; ctx.lineWidth = 12; ctx.strokeRect(8, 8, 1064, 1334);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 64px Arial'; ctx.fillText('Eneji', 115, 120);
    ctx.fillStyle = '#ffbd00'; ctx.fillText('Stats', 305, 120);
  }
  const club = readFirst(player, ['current_club','club','club_name'], 'Free Agent');
  const playedPosition = readFirst(match, ['position_display','start_position','role','position','player_position'], playerPosition || '—');
  const home = matchTeamName(match, 'home');
  const away = matchTeamName(match, 'away');
  const homeScore = matchScore(match, 'home');
  const awayScore = matchScore(match, 'away');
  const competition = readFirst(match, ['competition','competition_name','match_type'], 'Match Day');
  const venue = venueName(match) || venueAddress(match);
  const minutes = matchMinutes(match);
  const stats = match.stats || {};
  const cover = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
  cover(330, 235, 690, 235, '#182663');
  cover(45, 495, 310, 145, '#0d174f');
  cover(45, 680, 990, 410, '#0d174f');
  const photoX = 187, photoY = 356, photoR = 135;
  try {
    const photo = await loadShareImage(photoUrl);
    const scale = Math.max((photoR * 2) / photo.naturalWidth, (photoR * 2) / photo.naturalHeight);
    const width = photo.naturalWidth * scale, height = photo.naturalHeight * scale;
    ctx.save(); ctx.beginPath(); ctx.arc(photoX, photoY, photoR, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(photo, photoX - width / 2, photoY - height / 2, width, height); ctx.restore();
  } catch {
    ctx.fillStyle = '#284ca0'; ctx.beginPath(); ctx.arc(photoX, photoY, photoR, 0, Math.PI * 2); ctx.fill();
    fitCanvasText(ctx, (fullName || 'P').split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase(), photoX - 48, photoY + 26, 96, 64, 900);
  }
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(photoX, photoY, photoR + 5, 0, Math.PI * 2); ctx.stroke();
  fitCanvasText(ctx, fullName.toUpperCase(), 355, 310, 640, 50, 900);
  fitCanvasText(ctx, `${club}  /  ${playedPosition}`, 355, 350, 640, 26, 800, '#dce7ff');
  fitCanvasText(ctx, `${home}  ${homeScore}  –  ${awayScore}  ${away}`, 355, 399, 640, 29, 900, '#ffffff');
  fitCanvasText(ctx, `${fmtDate(matchDate(match))}  ·  ${competition}`, 355, 442, 640, 22, 700, '#82d6b1');
  if (venue) fitCanvasText(ctx, venue, 355, 466, 640, 18, 700, '#dce7ff');
  fitCanvasText(ctx, String(minutes), 75, 620, 190, 82, 900, '#ffbd00');
  fitCanvasText(ctx, 'MIN', 225, 615, 85, 26, 900, '#ffffff');
  fitCanvasText(ctx, 'KEY MATCH METRICS', 80, 735, 520, 24, 900, '#dce7ff', 'ui-monospace, SFMono-Regular, Menlo, monospace');
  const metrics = getShareCardMetrics(playerRole, stats, playerCategory).slice(0, 9);
  const columns = [80, 395, 710];
  metrics.forEach((metric, index) => {
    const x = columns[index % 3], y = 800 + Math.floor(index / 3) * 108;
    ctx.fillStyle = ['#ff8a22','#62c28b','#4e9be8','#f3c548','#a3c9f7','#71d8a0','#e8bc45','#ca8ad3','#ffbd00'][index];
    ctx.fillRect(x, y - 25, 9, 64);
    fitCanvasText(ctx, metric[0], x + 25, y - 2, 250, 17, 800, '#dce7ff', 'Arial, sans-serif');
    fitCanvasText(ctx, shareMetricValue(metric[1], metric[2]), x + 25, y + 35, 250, 35, 900, '#ffffff', 'Arial, sans-serif');
  });
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Unable to encode the share image.')), 'image/png'));
};
export const createMatchPngFile = async (payload) => {
  const blob = await createMatchSharePng(payload);
  const safeName = String(payload.fullName || 'player').trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'player';
  return new File([blob], `${safeName}-enejistats-match-report.png`, { type: 'image/png' });
};
export const downloadMatchPngFile = (file) => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
export const shareMatchPng = async (payload) => {
  const file = await createMatchPngFile(payload);
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ title: `${payload.fullName} Match Report`, text: `Match report for ${payload.fullName} on EnejiStats.`, files: [file] });
    return 'shared';
  }
  downloadMatchPngFile(file);
  return 'downloaded';
};
