/**
 * AgreementModal — send a content management agreement to a player, or see and
 * withdraw the one already waiting for their answer.
 *
 * The player must accept with the verification code EnejiStats sends them; an
 * agreement runs for at most one year (enforced by POST /content-manager/contracts).
 */
import { useMemo, useState } from 'preact/hooks';
import { ApiError, cmApi } from '../../api';
import Avatar from '../../components/Avatar';
import ModalDrawer from '../../components/ModalDrawer';
import { fmtDate, lc, statusTone, titleCase, todayIso } from '../../lib/format';
import { useDashboard } from '../../state/useContentManager';
import type { Dict } from '../../types';

const plusOneYear = (iso: string): string => {
  const date = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
};

export default function AgreementModal({ player, onClose }: { player: Dict; onClose: () => void }) {
  const { data, toast, reload } = useDashboard();
  const playerId = String(player.player_id || player.id || player.user_id || '');
  const name = String(player.name || player.full_name || 'Player');
  const existing = useMemo(() => data.contracts.find((c) => String(c.player_id) === playerId && ['pending', 'active'].includes(lc(c.status))) || null, [data.contracts, playerId]);
  const [form, setForm] = useState(() => {
    const start = todayIso();
    return {
      title: 'Content Management Agreement', start_date: start, end_date: plusOneYear(start),
      responsibilities: 'Social publishing, verified statistics coordination, content scheduling and player-performance communications.',
      message: 'I would like to manage your EnejiStats content: requesting your match statistics, publishing your verified performance cards and coordinating your player communications.',
      notes: '',
    };
  });
  const [busy, setBusy] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const set = (key: keyof typeof form) => (event: Event) => setForm((f) => ({ ...f, [key]: (event.currentTarget as HTMLInputElement).value }));

  const maxEnd = plusOneYear(form.start_date);
  const problem = !form.title.trim() ? 'Enter an agreement title.'
    : !form.start_date || !form.end_date ? 'Choose a start date and an end date.'
    : form.end_date <= form.start_date ? 'The end date must be after the start date.'
    : maxEnd && form.end_date > maxEnd ? 'An agreement can run for at most one year.' : '';

  const submit = async (event: Event) => {
    event.preventDefault();
    if (busy || problem) { if (problem) toast(problem, 'error'); return; }
    setBusy(true);
    try {
      await cmApi.createContract({ player_id: playerId, ...form });
      toast(`Agreement sent to ${name}. It becomes active when the player accepts it.`, 'success', 6000);
      await reload(['contracts', 'players']);
      onClose();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The agreement could not be sent.', 'error');
      void reload(['contracts']);
    } finally { setBusy(false); }
  };

  const withdraw = async () => {
    if (!existing || busy) return;
    setBusy(true);
    try {
      await cmApi.terminateContract(existing.contract_id, 'Withdrawn by content manager before player acceptance.');
      toast('Request withdrawn. The player has been notified.', 'success');
      await reload(['contracts', 'players']);
      onClose();
    } catch (error) {
      toast(error instanceof ApiError ? error.message : 'The request could not be withdrawn.', 'error');
    } finally { setBusy(false); setConfirmWithdraw(false); }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-file-signature" aria-hidden="true"></i> Content management agreement</>} onClose={() => { if (!busy) onClose(); }} width={640} labelId="cm-agreement-title" dismissOnBackdrop={!busy}>
      <div class="cm-person">
        <Avatar name={name} src={player.photo_url || player.photoUrl || player.player_photo} size={56} />
        <div>
          <div class="cm-person__name">{name}</div>
          <div class="cm-person__meta">{[player.club || player.current_club || player.player_club || 'Unattached', player.position || player.player_position, player.nationality].filter(Boolean).join(' · ')}</div>
          <div class="cm-person__id">{playerId}</div>
        </div>
        {existing ? <span class={`badge badge-${statusTone(existing.status)}`} style="margin-left:auto;">{titleCase(existing.status)}</span> : null}
      </div>

      {existing ? (
        <>
          <div class={`note note-${lc(existing.status) === 'active' ? 'green' : 'amber'}`}>
            <i class={`fas ${lc(existing.status) === 'active' ? 'fa-circle-check' : 'fa-hourglass-half'}`} aria-hidden="true"></i>{' '}
            {lc(existing.status) === 'active'
              ? `You are managing ${name} under agreement ${existing.contract_id}.`
              : `Agreement ${existing.contract_id} is waiting for ${name} to accept it with the verification code EnejiStats sent them.`}
          </div>
          <div class="kv-grid">
            <div><span class="kv-k">Title</span><span class="kv-v">{existing.title || 'Content Management Agreement'}</span></div>
            <div><span class="kv-k">Start</span><span class="kv-v">{fmtDate(existing.start_date)}</span></div>
            <div><span class="kv-k">End</span><span class="kv-v">{fmtDate(existing.end_date)}</span></div>
            <div><span class="kv-k">Sent</span><span class="kv-v">{fmtDate(existing.created_at)}</span></div>
          </div>
          <div class="btn-row" style="justify-content:flex-end;margin-top:1rem;">
            <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Close</button>
            {lc(existing.status) === 'pending' ? (confirmWithdraw
              ? <button type="button" class="btn btn-danger" disabled={busy} onClick={() => { void withdraw(); }}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Withdrawing…</> : 'Yes, withdraw the request'}</button>
              : <button type="button" class="btn btn-outline danger" onClick={() => setConfirmWithdraw(true)}><i class="fas fa-rotate-left" aria-hidden="true"></i> Withdraw request</button>) : null}
          </div>
        </>
      ) : (
        <form onSubmit={submit}>
          <div class="mc-grid">
            <div class="mc-span-3 fg"><label class="fl" for="cm-ag-title">Agreement title *</label><input id="cm-ag-title" class="fc" value={form.title} maxLength={120} required onInput={set('title')} /></div>
            <div class="fg"><label class="fl" for="cm-ag-start">Start date *</label><input id="cm-ag-start" class="fc" type="date" value={form.start_date} min={todayIso()} required onInput={set('start_date')} /></div>
            <div class="fg"><label class="fl" for="cm-ag-end">End date *</label><input id="cm-ag-end" class="fc" type="date" value={form.end_date} min={form.start_date} max={maxEnd || undefined} required onInput={set('end_date')} /><div class="fhint">At most one year after the start date.</div></div>
            <div class="mc-span-3 fg"><label class="fl" for="cm-ag-resp">What you will manage</label><textarea id="cm-ag-resp" class="fc" rows={2} maxLength={600} value={form.responsibilities} onInput={set('responsibilities')}></textarea></div>
            <div class="mc-span-3 fg"><label class="fl" for="cm-ag-msg">Message to the player</label><textarea id="cm-ag-msg" class="fc" rows={3} maxLength={800} value={form.message} onInput={set('message')}></textarea></div>
            <div class="mc-span-3 fg"><label class="fl" for="cm-ag-notes">Notes (optional)</label><textarea id="cm-ag-notes" class="fc" rows={2} maxLength={600} value={form.notes} onInput={set('notes')}></textarea></div>
          </div>
          <div class="note note-blue"><i class="fas fa-shield-halved" aria-hidden="true"></i> The agreement stays <strong>Pending</strong> until the player accepts it with a 12-character verification code sent only to them. The player can decline, and either side can end an active agreement.</div>
          {problem ? <div class="fhint" role="alert" style="color:#b45309;">{problem}</div> : null}
          <div class="btn-row" style="justify-content:flex-end;margin-top:1rem;">
            <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" class="btn btn-primary" disabled={busy || !!problem}>{busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Sending…</> : <><i class="fas fa-paper-plane" aria-hidden="true"></i> Send for player approval</>}</button>
          </div>
        </form>
      )}
    </ModalDrawer>
  );
}
