/** AgreementsTab — content management agreements with clubs (ClubAgreements) and players: pending, active and closed. */
import { useMemo, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../api';
import Avatar from '../components/Avatar';
import ConfirmDialog from '../components/ConfirmDialog';
import EmptyState from '../components/EmptyState';
import SubTabs from '../components/SubTabs';
import { daysUntil, fmtDate, lc, plural, statusTone, titleCase } from '../lib/format';
import { useDashboard } from '../state/useContentManager';
import ClubAgreements from './ClubAgreements';
import type { Contract } from '../types';

type View = 'all' | 'active' | 'pending' | 'closed';
const bucket = (c: Contract): Exclude<View, 'all'> => (lc(c.status) === 'active' ? 'active' : lc(c.status) === 'pending' ? 'pending' : 'closed');

export default function AgreementsTab() {
  const { data, failed, reload, toast, goTab, requestStats, openReport } = useDashboard();
  const { contracts, players } = data;
  const [kind, setKind] = useState<'players' | 'clubs'>('players');
  const [view, setView] = useState<View>('all');
  const [target, setTarget] = useState<Contract | null>(null);
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => ({
    active: contracts.filter((c) => bucket(c) === 'active').length,
    pending: contracts.filter((c) => bucket(c) === 'pending').length,
  }), [contracts]);
  const visible = contracts.filter((c) => view === 'all' || bucket(c) === view);
  const managed = (c: Contract) => players.find((p) => p.player_id === String(c.player_id));

  const end = async (reason: string) => {
    if (!target || busy) return;
    const pending = bucket(target) === 'pending';
    setBusy(true);
    try {
      await cmApi.terminateContract(target.contract_id, reason || (pending ? 'Withdrawn by content manager before player acceptance.' : ''));
      toast(pending ? 'Request withdrawn. The player has been notified.' : 'Agreement ended. The player has been notified.', 'success');
      setTarget(null);
      await reload(['contracts', 'players', 'clubs', 'linkedMatches']);
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The agreement could not be updated.', 'error');
      void reload(['contracts']);
    } finally { setBusy(false); }
  };

  const kinds = <SubTabs label="Agreement type" active={kind} onChange={setKind} items={[
    { id: 'players', label: 'Players', icon: 'fa-user' }, { id: 'clubs', label: 'Clubs', icon: 'fa-shield-halved' },
  ]} />;
  if (kind === 'clubs') return <div>{kinds}<ClubAgreements /></div>;

  return (
    <div>
      {kinds}
      {target ? (
        bucket(target) === 'pending'
          ? <ConfirmDialog title="Withdraw this request?" icon="fa-rotate-left" danger busy={busy} confirmLabel="Yes, withdraw"
              message={`${target.player_name || 'The player'} has not answered yet. Withdrawing cancels the agreement and notifies them.`}
              onConfirm={(reason) => { void end(reason); }} onCancel={() => { if (!busy) setTarget(null); }} />
          : <ConfirmDialog title="End this agreement?" icon="fa-link-slash" danger busy={busy} confirmLabel="End agreement"
              message={`You will stop managing ${target.player_name || 'this player'}: they leave your portfolio and you can no longer request statistics for them. Requests already submitted are not affected.`}
              reasonLabel="Reason for ending the agreement" reasonRequired reasonMinLength={10} reasonPlaceholder="Tell the player why the agreement is ending."
              onConfirm={(reason) => { void end(reason); }} onCancel={() => { if (!busy) setTarget(null); }} />
      ) : null}

      <section class="card" aria-labelledby="cm-agreements-title">
        <div class="card-title">
          <span id="cm-agreements-title"><i class="fas fa-file-signature"></i> Content Management Agreements</span>
          <button type="button" class="btn btn-primary btn-sm" onClick={() => goTab('discover')}><i class="fas fa-user-plus" aria-hidden="true"></i> New agreement</button>
        </div>
        <div class="mc-sub">A player joins your portfolio when they accept your agreement with the verification code EnejiStats sends them. Either side can end an active agreement.</div>
        <SubTabs label="Agreement status" active={view} onChange={setView} items={[
          { id: 'all', label: 'All' }, { id: 'active', label: 'Active', badge: counts.active, badgeTone: 'amber' },
          { id: 'pending', label: 'Pending', badge: counts.pending }, { id: 'closed', label: 'Closed' },
        ]} />

        {failed.includes('contracts') && !contracts.length
          ? <EmptyState tone="error" icon="fa-cloud-bolt" title="Agreements could not be loaded" hint="Check your connection and try again." onRetry={() => { void reload(['contracts']); }} />
          : visible.length ? (
            <div class="cm-agreement-grid">
              {visible.map((c) => {
                const state = bucket(c);
                const days = state === 'active' ? daysUntil(c.end_date) : null;
                const player = managed(c);
                return (
                  <article key={c.contract_id} class={`cm-agreement cm-agreement--${state}`} aria-label={`Agreement with ${c.player_name || c.player_id}`}>
                    <header class="cm-agreement__head">
                      <Avatar name={c.player_name} src={c.player_photo} size={48} />
                      <div>
                        <div class="cm-agreement__name">{c.player_name || c.player_id}</div>
                        <div class="cm-agreement__meta">{[c.player_club || 'Unattached', c.player_position].filter(Boolean).join(' · ')}</div>
                      </div>
                      <span class={`badge badge-${statusTone(c.status)}`}>{titleCase(c.status)}</span>
                    </header>
                    <div class="cm-agreement__title">{c.title || 'Content Management Agreement'}</div>
                    <dl class="kv-grid">
                      <div><dt class="kv-k">Start</dt><dd class="kv-v">{fmtDate(c.start_date)}</dd></div>
                      <div><dt class="kv-k">End</dt><dd class="kv-v">{fmtDate(c.end_date)}</dd></div>
                      <div><dt class="kv-k">Reference</dt><dd class="kv-v mono">{c.contract_id}</dd></div>
                      <div><dt class="kv-k">{state === 'closed' ? 'Closed' : 'Sent'}</dt><dd class="kv-v">{fmtDate(state === 'closed' ? (c.terminated_at || c.declined_at || c.updated_at) : c.created_at)}</dd></div>
                    </dl>
                    {c.responsibilities ? <p class="cm-agreement__text"><strong>Scope:</strong> {c.responsibilities}</p> : null}
                    {state === 'closed' && c.termination_reason ? <p class="cm-agreement__text"><strong>Reason:</strong> {c.termination_reason}</p> : null}
                    {state === 'pending' ? <div class="note note-amber"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Waiting for the player to accept with their verification code.</div> : null}
                    {days !== null && days >= 0 && days <= 30 ? <div class="note note-amber"><i class="fas fa-calendar-xmark" aria-hidden="true"></i> Ends in {plural(days, 'day')}. Send a new agreement after it ends to keep managing this player.</div> : null}
                    {days !== null && days < 0 ? <div class="note note-red"><i class="fas fa-calendar-xmark" aria-hidden="true"></i> The end date has passed.</div> : null}
                    {state !== 'closed' ? (
                      <footer class="cm-agreement__actions">
                        {state === 'active' && player ? <button type="button" class="btn btn-primary btn-sm" onClick={() => requestStats([player.player_id])}><i class="fas fa-chart-line" aria-hidden="true"></i> Request stats</button> : null}
                        {state === 'active' && player ? <button type="button" class="btn btn-outline btn-sm" onClick={() => openReport(player)}><i class="fas fa-file-lines" aria-hidden="true"></i> Report</button> : null}
                        <button type="button" class="btn btn-outline btn-sm danger" onClick={() => setTarget(c)}>
                          <i class={`fas ${state === 'pending' ? 'fa-rotate-left' : 'fa-link-slash'}`} aria-hidden="true"></i> {state === 'pending' ? 'Withdraw request' : 'End agreement'}
                        </button>
                      </footer>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState icon="fa-file-signature" title={contracts.length ? 'No agreements in this view' : 'No agreements yet'}
              hint={contracts.length ? undefined : 'Find a player and send them a content management agreement to start your portfolio.'}>
              {!contracts.length ? <button type="button" class="btn btn-primary btn-sm" style="margin-top:.6rem;" onClick={() => goTab('discover')}><i class="fas fa-compass" aria-hidden="true"></i> Find players</button> : null}
            </EmptyState>
          )}
      </section>
    </div>
  );
}
