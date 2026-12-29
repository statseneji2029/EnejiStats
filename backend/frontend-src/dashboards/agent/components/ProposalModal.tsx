/** ProposalModal — send a representation proposal (at most one year) to a player. */
import { useState } from 'preact/hooks';
import { contractApi } from '../api';
import { errorText, parse } from '../lib/format';
import { isoDay } from '../lib/players';
import { useDash } from '../state/useDash';
import type { AgentPlayer } from '../types';
import ModalDrawer from './ModalDrawer';
import { BusyButton, Field } from './ui';

export default function ProposalModal({ player, onClose, onSent }: { player: AgentPlayer; onClose: () => void; onSent: () => void }) {
  const { uid, toast, refresh } = useDash();
  const [start, setStart] = useState(isoDay(0));
  const [end, setEnd] = useState(isoDay(365));
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const startDate = parse(start);
  const endDate = parse(end);
  const limit = startDate ? new Date(startDate.getFullYear() + 1, startDate.getMonth(), startDate.getDate()) : null;
  const dateError = !startDate || !endDate ? 'Choose both dates.'
    : endDate <= startDate ? 'The end date must be after the start date.'
      : limit && endDate > limit ? 'A proposal can cover at most one year.' : '';

  const submit = async (event: Event) => {
    event.preventDefault();
    if (dateError || busy) return;
    setBusy(true);
    setError('');
    try {
      await contractApi.propose(uid, { playerId: player.id, proposedStartDate: start, proposedEndDate: end, message: message.trim() || undefined });
      toast(`Proposal sent to ${player.name || 'the player'}.`, 'success');
      refresh();
      onSent();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-paper-plane" aria-hidden="true"></i> Send proposal</>} onClose={onClose} width={520} labelId="ag-proposal">
      <form onSubmit={submit} noValidate>
        <p class="ag-muted" style="margin-bottom:.75rem;">To <strong>{player.name || 'this player'}</strong>{player.club ? ` (${player.club})` : ''}. The player receives a verification code and accepts or declines from their dashboard.</p>
        <div class="form-row">
          <Field label="Start date" type="date" value={start} onInput={setStart} required min={isoDay(0)} />
          <Field label="End date" type="date" value={end} onInput={setEnd} required min={start} error={dateError && start && end ? dateError : undefined} hint="At most one year after the start date." />
        </div>
        <Field label="Message to the player" value={message} onInput={setMessage} rows={4} maxLength={1000} placeholder="Introduce yourself and what you offer." />
        {error ? <p class="ag-reason" role="alert">{error}</p> : null}
        <div class="btn-row" style="justify-content:flex-end;">
          <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <BusyButton type="submit" busy={busy} disabled={!!dateError} busyLabel="Sending…"><i class="fas fa-paper-plane" aria-hidden="true"></i> Send proposal</BusyButton>
        </div>
      </form>
    </ModalDrawer>
  );
}
