/** ConfirmDialog — replaces browser confirm()/prompt() with an accessible dialog. */
import { useState } from 'preact/hooks';
import ModalDrawer from './ModalDrawer';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  icon?: string;
  danger?: boolean;
  /** When set, the dialog collects a reason and passes it to onConfirm. */
  reasonLabel?: string;
  reasonRequired?: boolean;
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}

export default function ConfirmDialog({ title, message, confirmLabel, icon = 'fa-circle-question', danger, reasonLabel, reasonRequired, busy, onConfirm, onCancel }: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const blocked = busy || (!!reasonLabel && !!reasonRequired && !reason.trim());
  return (
    <ModalDrawer title={<><i class={`fas ${icon}`} aria-hidden="true"></i> {title}</>} onClose={onCancel} width={480} labelId="ad-confirm-title">
      <p class="confirm-dialog__message">{message}</p>
      {reasonLabel ? (
        <div class="form-group">
          <label for="ad-confirm-reason">{reasonLabel}{reasonRequired ? '' : ' (optional)'}</label>
          <textarea id="ad-confirm-reason" class="ad-textarea" rows={3} value={reason} maxLength={500} data-autofocus onInput={(event) => setReason(event.currentTarget.value)}></textarea>
        </div>
      ) : null}
      <div class="btn-row">
        <button type="button" class="btn btn-outline" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="button" class={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={blocked} onClick={() => onConfirm(reason.trim())}>
          {busy ? <><i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Working…</> : confirmLabel}
        </button>
      </div>
    </ModalDrawer>
  );
}
