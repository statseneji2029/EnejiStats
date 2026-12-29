// @ts-nocheck — ported from the original EnejiStats club stats tab; logic preserved line for line.
/** Club stats engine — metric schema, alias resolution and per-side / per-half readers for match records. */
export const SCHEMA=[
{id:'attack',title:'ATTACK',fields:[['goals_for','Goals For'],['goals_against','Goals Against'],['assists','Assists'],['shots_total','Total Shots'],['shots_on_target','Shots On Target'],['big_chances','Big Chances'],['corners','Corner Kicks'],['offsides','Offsides']]},
{id:'control',title:'MATCH CONTROL',fields:[['possession','Possession %']]},
{id:'passing',title:'PASSING',fields:[['passes_total','Passes Attempted'],['passes_accurate','Passes Completed'],['passes_unsuccessful','Unsuccessful Passes'],['pass_accuracy','Pass Accuracy %'],['long_passes','Long Passes'],['crosses_total','Crosses Attempted'],['crosses_accurate','Accurate Crosses'],['key_passes','Key Passes']]},
{id:'defence',title:'DEFENDING',fields:[['tackles_total','Tackles'],['tackles_won','Tackles Won'],['tackles_lost','Tackles Lost'],['interceptions','Interceptions'],['clearances','Clearances'],['duels_won','Duels Won'],['fouls_committed','Fouls Committed']]},
{id:'goalkeeping',title:'GOALKEEPING',fields:[['saves','Saves'],['shots_faced','Shots Faced'],['save_percentage','Save Percentage %'],['goals_against_avg','Goals Against Average'],['clean_sheets','Clean Sheets']]},
{id:'discipline',title:'DISCIPLINE',fields:[['yellow_cards','Yellow Cards'],['red_cards','Red Cards'],['fouls_won','Fouls Won']]}
];
export const METRIC_ALIASES={
 goals_for:['goals_for','goals','goals_scored'],goals_against:['goals_against','goals_conceded','conceded'],
 shots_total:['shots_total','shots','total_shots'],shots_on_target:['shots_on_target','shots_on_goal','on_target_shots'],
 big_chances:['big_chances','big_chances_created'],corners:['corners','corner_kicks','corner'],offsides:['offsides','offside'],
 possession:['possession','possession_pct','possession_percentage'],passes_total:['passes_total','passes','passes_attempted','total_passes'],
 passes_accurate:['passes_accurate','passes_completed','accurate_passes','successful_passes','completed_passes'],
 pass_accuracy:['pass_accuracy','passing_accuracy','pass_accuracy_pct'],long_passes:['long_passes','long_passes_completed'],
 long_passes_accurate:['long_passes_accurate','successful_long_passes','accurate_long_passes'],
 crosses_total:['crosses_total','crosses','total_crosses','crosses_attempted'],crosses_accurate:['crosses_accurate','accurate_crosses','successful_crosses','crosses_completed'],
 key_passes:['key_passes'],tackles_total:['tackles_total','tackles','total_tackles'],tackles_won:['tackles_won','successful_tackles'],
 interceptions:['interceptions'],clearances:['clearances'],duels_won:['duels_won','aerial_duels_won'],saves:['saves','goalkeeper_saves'],
 shots_faced:['shots_faced','shots_on_target_faced'],penalty_saves:['penalty_saves'],goals_against_avg:['goals_against_avg'],
 save_percentage:['save_percentage','save_pct'],clean_sheets:['clean_sheets','clean_sheet'],yellow_cards:['yellow_cards','yellow_card'],
 red_cards:['red_cards','red_card'],fouls_committed:['fouls_committed','fouls','fouls_given'],fouls_won:['fouls_won']
};
export const COMPARE=SCHEMA.flatMap(group=>group.fields.map(([key,label])=>[key,label,key.includes('percentage')||key==='possession'||key==='pass_accuracy'||key==='save_percentage'?'%':'']));
export const AVG_KEYS=['possession','pass_accuracy','goals_against_avg','save_percentage'];
export const PCT_KEYS=['possession','pass_accuracy','save_percentage'];

export const n=v=>{if(v===null||v===undefined||v==='')return null;const x=Number(String(v).replace(/%$/,''));return Number.isFinite(x)?x:null};
export const fmt=v=>v==null?'—':Number.isInteger(Number(v))?String(v):Number(v).toFixed(1);
export const dateOf=m=>m&&(m.date||m.match_date);
export const fmtDate=d=>{if(!d)return '';const x=new Date(d);return isNaN(x)?String(d):x.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'})};
export const flattenMetricObject=(raw)=>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
  const flat={};
  Object.entries(raw).forEach(([key,value])=>{
    if(value&&typeof value==='object'&&!Array.isArray(value)){
      if(['periods','halves','first_half','second_half','time_bands','time_band','timeBands'].includes(key))return;
      Object.assign(flat,flattenMetricObject(value));
    }else if(value!==null&&value!==undefined&&value!=='')flat[key]=value;
  });
  return {...flat,...Object.fromEntries(Object.entries(raw).filter(([,v])=>v===null||typeof v!=='object'))};
};
export const canonicalMetricObject=(raw)=>{
  const flat=flattenMetricObject(raw),out={...flat};
  Object.entries(METRIC_ALIASES).forEach(([canonical,aliases])=>{
    for(const alias of aliases){if(flat[alias]!==undefined&&flat[alias]!==null&&flat[alias]!==''){out[canonical]=flat[alias];break}}
  });
  const derive=(target,left,right)=>{if(out[target]==null&&n(out[left])!==null&&n(out[right])!==null)out[target]=Math.max(0,n(out[left])-n(out[right]))};
  derive('passes_unsuccessful','passes_total','passes_accurate');
  derive('tackles_lost','tackles_total','tackles_won');
  derive('long_passes_unsuccessful','long_passes','long_passes_accurate');
  derive('crosses_unsuccessful','crosses_total','crosses_accurate');
  if(out.pass_accuracy==null&&n(out.passes_total)>0&&n(out.passes_accurate)!==null)out.pass_accuracy=100*n(out.passes_accurate)/n(out.passes_total);
  if(out.save_percentage==null&&n(out.shots_faced)>0&&n(out.saves)!==null)out.save_percentage=100*n(out.saves)/n(out.shots_faced);
  return out;
};
export const statsFor=(m,side)=>{
  const raw=m?.[side+'_stats']||m?.[side+'Stats']||m?.statistics?.[side]||m?.stats?.[side]||m?.[side]?.statistics||{};
  return canonicalMetricObject(raw);
};
export const periodStatsFor=(m,side,period)=>{
  const raw=m?.[side+'_stats']||m?.[side+'Stats']||m?.statistics?.[side]||{};
  const nested=raw?.[period]||raw?.periods?.[period]||raw?.halves?.[period]||raw?.overview?.[period]||{};
  return canonicalMetricObject(nested);
};
export const timeBandRows=(m,side)=>{
  const raw=m?.[side+'_stats']?.time_bands||m?.[side+'_stats']?.time_band||m?.[side+'_stats']?.timeBands||m?.statistics?.[side]?.time_bands||m?.time_bands?.[side]||{};
  if(Array.isArray(raw))return raw.map((x,i)=>({label:x.label||x.band||x.time_band||`Band ${i+1}`,values:x.stats||x.metrics||x}));
  return Object.entries(raw||{}).filter(([,v])=>v&&typeof v==='object').map(([label,values])=>({label:label.replace(/_/g,' '),values}));
};
export const homeName=m=>m.home_team||m.homeTeam||'Home';
export const awayName=m=>m.away_team||m.awayTeam||'Away';
export const homeScore=m=>m.home_score??m.score?.home??m.score?.home_score;
export const awayScore=m=>m.away_score??m.score?.away??m.score?.away_score;
