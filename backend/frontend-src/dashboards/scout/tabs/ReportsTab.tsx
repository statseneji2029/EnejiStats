/** Reports — every scouting report with its stored snapshot; open, print or delete. */
import { useEffect, useState } from 'preact/hooks';
import { reportApi } from '../api';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import ModalDrawer from '../components/ModalDrawer';
import ReportModal from '../components/ReportModal';
import { KV, Loadable, SectionHead, Tag } from '../components/ui';
import { errorText, first, formatDateTime, text, titleCase } from '../lib/format';
import { ageCell, placeOf, statLabel, statValue, toClub, toPlayer, toReport } from '../lib/normalize';
import { useDash } from '../state/useDash';
import { useLoad } from '../state/useLoad';
import type { Dict, ScoutReport } from '../types';

const TYPE_LABEL: Record<string, string> = { player: 'Player report', club: 'Club analysis', player_comparison: 'Comparison', watchlist_summary: 'Watchlist summary' };
const TYPE_ICON: Record<string, string> = { player: 'fa-user', club: 'fa-shield-halved', player_comparison: 'fa-scale-balanced', watchlist_summary: 'fa-star' };

function StatGrid({ stats }: { stats: unknown }) {
  const entries = Object.entries((stats ?? {}) as Dict).filter(([, value]) => typeof value === 'number') as [string, number][];
  if (!entries.length) return null;
  return <dl class="sc-facts">{entries.map(([key, value]) => <div key={key}><dt>{statLabel(key)}</dt><dd>{statValue(value)}</dd></div>)}</dl>;
}

function ReportSheet({ report, author }: { report: ScoutReport; author: string }) {
  const content = report.content;
  const player = report.raw.player_snapshot ? toPlayer(report.raw.player_snapshot) : null;
  const club = report.raw.club_snapshot ? toClub(report.raw.club_snapshot) : null;
  const compared: Dict[] = Array.isArray(content.comparison) ? content.comparison : [];
  const comparedPlayers = Array.isArray(report.raw.comparison_snapshots) ? (report.raw.comparison_snapshots as Dict[]).map(toPlayer) : [];
  const watchCount = Array.isArray(report.raw.watchlist_snapshot) ? report.raw.watchlist_snapshot.length : 0;
  return (
    <div class="sc-sheet">
      <div class="sc-sheet__head">
        <div><div class="sc-sheet__brand">Eneji<span>Stats</span></div><div class="sc-muted">Scouting report</div></div>
        <div style="text-align:right;"><div class="sc-muted">{formatDateTime(report.createdAt)}</div><div class="sc-muted">Prepared by {author}</div></div>
      </div>
      <h3>{report.title}</h3>
      <div class="sc-chips" style="margin:.4rem 0 .8rem;">
        <Tag tone="blue" icon={TYPE_ICON[report.type]}>{TYPE_LABEL[report.type] ?? titleCase(report.type)}</Tag>
        {content.rating ? <Tag tone="amber" icon="fa-star">{content.rating} / 5</Tag> : null}
        {text(content.recommendation) ? <Tag tone="green" icon="fa-flag">{content.recommendation}</Tag> : null}
      </div>
      {player ? (
        <>
          <h4 class="sc-sub">Player at the time of the report</h4>
          <KV rows={[['Name', player.name], ['ID', player.id], ['Position', player.position], ['Club', player.club || 'No club'], ['Level', titleCase(player.level)], ['Age', ageCell(player)], ['Nationality', player.nationality], ['Location', placeOf(player)], ['Foot', titleCase(player.foot)], ['Height', player.height ? `${player.height} cm` : '']]} />
        </>
      ) : null}
      {club ? (
        <>
          <h4 class="sc-sub">Club at the time of the report</h4>
          <KV rows={[['Name', club.name], ['ID', club.id], ['Level', titleCase(club.category)], ['League', club.league], ['Location', placeOf(club)], ['Founded', club.founded]]} />
        </>
      ) : null}
      {content.stats ? (
        <>
          <h4 class="sc-sub">Statistics snapshot{content.stats.matches ? ` — ${content.stats.matches} approved match${content.stats.matches === 1 ? '' : 'es'}, score ${Number(content.stats.score || 0).toFixed(1)}` : ''}</h4>
          <StatGrid stats={content.stats.stats ?? content.stats} />
        </>
      ) : null}
      {report.type === 'player_comparison' ? (
        <>
          <h4 class="sc-sub">Players compared</h4>
          <ul class="sc-list">
            {(compared.length ? compared : comparedPlayers.map((item): Dict => ({ player_id: item.id, name: item.name }))).map((item) => (
              <li key={item.player_id}>
                <span class="sc-list__main"><strong>{item.name}</strong><span class="sc-mono">{item.player_id}</span></span>
                {typeof item.matches === 'number' ? <span class="sc-chip">{item.matches} matches · score {Number(item.score || 0).toFixed(1)}</span> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {report.type === 'watchlist_summary' ? <p class="info-note" style="margin:.6rem 0;">{watchCount} player{watchCount === 1 ? '' : 's'} were on the watchlist when this report was written.</p> : null}
      {text(content.strengths) ? <><h4 class="sc-sub">Strengths</h4><p class="sc-prose">{content.strengths}</p></> : null}
      {text(content.weaknesses) ? <><h4 class="sc-sub">Areas to improve</h4><p class="sc-prose">{content.weaknesses}</p></> : null}
      {report.notes ? <><h4 class="sc-sub">Assessment notes</h4><p class="sc-prose">{report.notes}</p></> : null}
    </div>
  );
}

export default function ReportsTab({ active }: { active: boolean }) {
  const { uid, user, toast, version, refresh, requested } = useDash();
  const reports = useLoad((signal) => reportApi.list(uid, signal).then((data) => (data.reports || []).map(toReport)), [uid, version], active);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState('');
  const [remove, setRemove] = useState<ScoutReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const detail = useLoad((signal) => reportApi.get(uid, openId, signal).then((data) => toReport(data.report)), [uid, openId], !!openId);
  const author = first(user.full_name, user.name) || uid;

  useEffect(() => {
    if (requested?.tab !== 'reports' || !requested.view) return;
    if (requested.view === 'new') setCreating(true); else setOpenId(requested.view);
  }, [requested]);

  const confirmRemove = async () => {
    if (!remove) return;
    setBusy(true);
    try {
      await reportApi.remove(uid, remove.id);
      toast('Report deleted.', 'success');
      setRemove(null);
      refresh();
    } catch (failure) {
      toast(errorText(failure), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div class="card">
        <SectionHead title="Scouting reports" icon="fa-file-lines" note="Each report keeps a snapshot of its subject from the day it was written.">
          <select class="sc-select" value={filter} aria-label="Filter by type" onChange={(event) => setFilter(event.currentTarget.value)}>
            <option value="">All types</option>
            {Object.entries(TYPE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="button" class="btn btn-primary btn-sm" onClick={() => setCreating(true)}><i class="fas fa-plus" aria-hidden="true"></i> New report</button>
        </SectionHead>
        <Loadable state={reports} label="Reports">
          {(rows) => {
            const visible = rows.filter((report) => !filter || report.type === filter);
            if (!rows.length) return <EmptyState icon="fa-file-lines" title="No reports yet" hint="Write a report from a player's or club's profile, from a comparison, or start one here." />;
            if (!visible.length) return <EmptyState icon="fa-filter" title="No report of this type" />;
            return (
              <ul class="sc-list">
                {visible.map((report) => (
                  <li key={report.id}>
                    <span class="sc-list__main">
                      <strong><i class={`fas ${TYPE_ICON[report.type] ?? 'fa-file'}`} aria-hidden="true"></i> {report.title}</strong>
                      <span>{TYPE_LABEL[report.type] ?? titleCase(report.type)} · {formatDateTime(report.createdAt)}{text(report.content.recommendation) ? ` · ${report.content.recommendation}` : ''}</span>
                    </span>
                    <button type="button" class="btn btn-outline btn-sm" onClick={() => setOpenId(report.id)}>Open</button>
                    <button type="button" class="sc-icon-btn" aria-label={`Delete ${report.title}`} onClick={() => setRemove(report)}><i class="fas fa-trash" aria-hidden="true"></i></button>
                  </li>
                ))}
              </ul>
            );
          }}
        </Loadable>
      </div>
      {creating ? <ReportModal onClose={() => setCreating(false)} /> : null}
      {openId ? (
        <ModalDrawer title="Scouting report" onClose={() => setOpenId('')} width={760} labelId="sc-report-view">
          <Loadable state={detail} label="Report">{(report) => <ReportSheet report={report} author={author} />}</Loadable>
          <div class="btn-row no-print" style="justify-content:flex-end;margin-top:1rem;">
            <button type="button" class="btn btn-outline" disabled={!detail.data} onClick={() => window.print()}><i class="fas fa-print" aria-hidden="true"></i> Print / save PDF</button>
            <button type="button" class="btn btn-primary" onClick={() => setOpenId('')}>Close</button>
          </div>
        </ModalDrawer>
      ) : null}
      {remove ? (
        <ConfirmDialog title="Delete this report?" icon="fa-trash" danger busy={busy} confirmLabel="Delete report"
          message={`“${remove.title}” will be removed permanently.`} onConfirm={confirmRemove} onCancel={() => setRemove(null)} />
      ) : null}
    </>
  );
}
