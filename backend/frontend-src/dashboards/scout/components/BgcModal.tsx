/** BgcModal — ask EnejiStats to run a background check on a player or a club. */
import { useState } from 'preact/hooks';
import { scoutApi } from '../api';
import { errorText } from '../lib/format';
import { useDash } from '../state/useDash';
import ModalDrawer from './ModalDrawer';
import { BusyButton, Field } from './ui';

const REASONS = ['Identity and age verification', 'Playing history verification', 'Contract and agent status', 'Disciplinary record', 'Club registration and standing', 'Other'];

export default function BgcModal({ subjectId, subjectType, subjectName, onClose }: { subjectId: string; subjectType: 'player' | 'club'; subjectName: string; onClose: () => void }) {
  const { uid, toast } = useDash();
  const [reason, setReason] = useState(REASONS[0]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reference, setReference] = useState('');
  const needsNotes = reason === 'Other' && notes.trim().length < 10;

  const submit = async (event: Event) => {
    event.preventDefault();
    if (busy || needsNotes) return;
    setBusy(true);
    setError('');
    try {
      const result = await scoutApi.backgroundCheck(uid, { subject_id: subjectId, subject_type: subjectType, reason, notes: notes.trim() || undefined });
      setReference(String(result.reference || result.request?.reference || ''));
      toast('Background check requested.', 'success');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDrawer title={<><i class="fas fa-user-shield" aria-hidden="true"></i> Request a background check</>} onClose={onClose} width={500} labelId="sc-bgc">
      {reference ? (
        <div class="support-open">
          <div class="support-open__icon"><i class="fas fa-circle-check" aria-hidden="true"></i></div>
          <div class="support-open__title">Request received</div>
          <p class="support-open__text">The EnejiStats team will review {subjectName} and notify you here when the check is complete.</p>
          <p>Reference: <strong class="sc-mono">{reference}</strong></p>
          <button type="button" class="btn btn-primary" style="margin-top:1rem;" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <p class="sc-muted" style="margin-bottom:.75rem;">Subject: <strong>{subjectName}</strong> <span class="sc-mono">({subjectId})</span></p>
          <Field label="What should be checked?" value={reason} onInput={setReason} options={REASONS} required />
          <Field label="Details" value={notes} onInput={setNotes} rows={4} maxLength={1000} required={reason === 'Other'}
            hint="Anything that helps the team, such as the claim you want confirmed." error={needsNotes && notes ? 'Describe what should be checked (at least 10 characters).' : undefined} />
          {error ? <p class="sc-reason" role="alert">{error}</p> : null}
          <div class="btn-row" style="justify-content:flex-end;">
            <button type="button" class="btn btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
            <BusyButton type="submit" busy={busy} disabled={needsNotes} busyLabel="Sending…">Send request</BusyButton>
          </div>
        </form>
      )}
    </ModalDrawer>
  );
}
