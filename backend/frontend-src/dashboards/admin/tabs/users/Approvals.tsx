/** Pending approvals — player and scout/DCO applications in one queue, each as a card with its registration details. */
import { useMemo, useState } from 'preact/hooks';
import { usersApi } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import EmptyState from '../../components/EmptyState';
import { Busy, Chips, Identity, KeyValues, Live, RefreshButton, Section, StatusBadge } from '../../components/ui';
import { fmtDate, human, listOf, personName, pick, safeUrl, timeAgo } from '../../lib/format';
import { useAction, useAdmin, useLoad } from '../../state/useAdmin';
import type { Dict } from '../../types';

type Kind = 'scout' | 'player';
interface Applicant { kind: Kind; id: string; record: Dict; }
type Filter = 'all' | Kind;

export default function Approvals({ active }: { active: boolean }) {
  const { toast, refreshQueue } = useAdmin();
  const [filter, setFilter] = useState<Filter>('all');
  const [rejecting, setRejecting] = useState<Applicant | null>(null);
  const { busy, run } = useAction(toast);
  const { data, loading, error, reload } = useLoad<Applicant[]>(async (signal) => {
    const [scouts, players] = await Promise.all([usersApi.pendingScouts(signal), usersApi.pendingPlayers(signal)]);
    const rows: Applicant[] = [
      ...listOf<Dict>(scouts, ['scouts']).map((record) => ({ kind: 'scout' as Kind, id: String(pick(record, ['scout_id', 'dco_id', 'user_id'])), record })),
      ...listOf<Dict>(players, ['players']).map((record) => ({ kind: 'player' as Kind, id: String(pick(record, ['player_id', 'user_id'])), record })),
    ];
    return rows.sort((a, b) => String(b.record.created_at || '').localeCompare(String(a.record.created_at || '')));
  }, [], active);

  const rows = useMemo(() => (data ?? []).filter((row) => filter === 'all' || row.kind === filter), [data, filter]);
  const countOf = (kind: Kind) => (data ?? []).filter((row) => row.kind === kind).length;
  const after = () => { reload(); refreshQueue(); };

  const approve = async (row: Applicant) => {
    if (await run(`approve:${row.id}`, () => usersApi.decide(row.kind, row.id, true), `${personName(row.record)} approved. They have been notified.`)) after();
  };
  const reject = async (reason: string) => {
    if (!rejecting) return;
    if (await run(`reject:${rejecting.id}`, () => usersApi.decide(rejecting.kind, rejecting.id, false, reason), `${personName(rejecting.record)} was not approved. They have been notified.`)) { setRejecting(null); after(); }
  };

  return (
    <Section title="Applications waiting for a decision" icon="fa-user-check" note="Approving activates the account. Rejecting records your reason and tells the applicant." actions={<RefreshButton onClick={after} busy={loading} />}>
      <Chips<Filter> label="Applicant type" active={filter} onChange={setFilter} items={[
        { id: 'all', label: 'All', count: data?.length ?? 0 }, { id: 'player', label: 'Players', count: countOf('player') }, { id: 'scout', label: 'Scouts / DCOs', count: countOf('scout') },
      ]} />
      <Live loading={loading} error={error} onRetry={reload} label="Loading applications…" hasData={!!data}>
        {rows.length ? (
          <div class="card-grid">
            {rows.map((row) => {
              const record = row.record;
              const docs = ([['ID document', pick(record, ['id_document_url', 'id_card_url', 'document_url'])], ['Photo', pick(record, ['photo_url', 'profile_photo', 'avatar'])]] as [string, string][]).filter(([, url]) => safeUrl(url));
              const missing = !row.id;
              return (
                <article key={`${row.kind}:${row.id || record._id}`} class="item-card">
                  <header class="item-card__head">
                    <Identity name={personName(record, 'Applicant')} sub={<span class="ad-mono">{row.id || 'No account ID'}</span>} tone={row.kind === 'scout' ? 'gold' : 'blue'} />
                    <span class="item-card__tags"><span class="pill pill-role">{row.kind === 'scout' ? 'Scout / DCO' : 'Player'}</span><StatusBadge value={record.approval_status || 'pending'} /></span>
                  </header>
                  <KeyValues items={[
                    ['Email', record.email], ['Phone', pick(record, ['phone', 'phone_number'])],
                    ['Location', [record.city || record.lga, record.state, record.country].filter(Boolean).join(', ')],
                    ['Applied', record.created_at ? `${fmtDate(record.created_at)} (${timeAgo(record.created_at)})` : ''],
                    ...(row.kind === 'player'
                      ? [['Position', record.position], ['Level', human(pick(record, ['player_level', 'level', 'category']))], ['Club', pick(record, ['club_name', 'current_club'])], ['Date of birth', record.date_of_birth ? fmtDate(record.date_of_birth) : '']] as [string, string][]
                      : [['Organisation', pick(record, ['organisation', 'organization', 'company'])], ['Experience', pick(record, ['experience', 'years_experience'])], ['Email verified', record.email_verified || record.is_verified ? 'Yes' : 'No']] as [string, string][]),
                  ]} />
                  {docs.length ? <div class="item-card__links">{docs.map(([label, url]) => <a key={label} href={safeUrl(url)} target="_blank" rel="noopener noreferrer"><i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i> {label}</a>)}</div> : null}
                  {missing ? <div class="info-note info-note--warn">This application has no account ID, so it cannot be decided here.</div> : (
                    <footer class="item-card__actions">
                      <button type="button" class="btn btn-success btn-sm" disabled={!!busy} onClick={() => approve(row)}><Busy busy={busy === `approve:${row.id}`} idle={<><i class="fas fa-check" aria-hidden="true"></i> Approve</>} /></button>
                      <button type="button" class="btn btn-danger btn-sm" disabled={!!busy} onClick={() => setRejecting(row)}><i class="fas fa-xmark" aria-hidden="true"></i> Reject</button>
                    </footer>
                  )}
                </article>
              );
            })}
          </div>
        ) : <EmptyState icon="fa-circle-check" title="No applications are waiting" hint="New player and scout registrations appear here." />}
      </Live>
      {rejecting ? (
        <ConfirmDialog title="Reject application" icon="fa-user-xmark" danger message={`${personName(rejecting.record)} will be told their application was not approved, with the reason you give.`}
          confirmLabel="Reject application" reasonLabel="Reason shown to the applicant" reasonRequired busy={busy.startsWith('reject')} onConfirm={reject} onCancel={() => setRejecting(null)} />
      ) : null}
    </Section>
  );
}
